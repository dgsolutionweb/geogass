use std::time::Duration;

use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;

const GEOCODE_TIMEOUT: Duration = Duration::from_secs(12);

#[derive(Debug, Clone, PartialEq)]
pub struct ReverseInfo {
    pub formatted_address: String,
    pub city: Option<String>,
    pub region: Option<String>,
    pub country: Option<String>,
    pub country_code: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ForwardInfo {
    pub latitude: f64,
    pub longitude: f64,
    pub info: ReverseInfo,
}

#[derive(Debug, Deserialize, Default)]
struct NominatimAddress {
    city: Option<String>,
    town: Option<String>,
    village: Option<String>,
    municipality: Option<String>,
    city_district: Option<String>,
    county: Option<String>,
    state: Option<String>,
    region: Option<String>,
    country: Option<String>,
    country_code: Option<String>,
    road: Option<String>,
    house_number: Option<String>,
    suburb: Option<String>,
    neighbourhood: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NominatimPlace {
    lat: Option<String>,
    lon: Option<String>,
    display_name: Option<String>,
    name: Option<String>,
    address: Option<NominatimAddress>,
}

fn non_empty(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

impl NominatimAddress {
    fn city(&self) -> Option<String> {
        [
            &self.city,
            &self.town,
            &self.village,
            &self.municipality,
            &self.city_district,
            &self.county,
        ]
        .into_iter()
        .find_map(|field| non_empty(field.as_deref()))
    }

    fn region(&self) -> Option<String> {
        [&self.state, &self.region, &self.county]
            .into_iter()
            .find_map(|field| non_empty(field.as_deref()))
    }

    fn country(&self) -> Option<String> {
        non_empty(self.country.as_deref())
    }

    fn country_code(&self) -> Option<String> {
        non_empty(self.country_code.as_deref()).map(|c| c.to_uppercase())
    }

    fn composed_address(&self) -> Option<String> {
        let street = match (non_empty(self.road.as_deref()), non_empty(self.house_number.as_deref())) {
            (Some(road), Some(number)) => Some(format!("{road}, {number}")),
            (Some(road), None) => Some(road),
            (None, _) => None,
        };
        let district = non_empty(self.suburb.as_deref()).or_else(|| non_empty(self.neighbourhood.as_deref()));
        let city = self.city();
        let region = self.region();
        let country = self.country();
        let parts: Vec<String> = [street, district, city, region, country]
            .into_iter()
            .flatten()
            .collect();
        if parts.is_empty() {
            None
        } else {
            Some(parts.join(", "))
        }
    }
}

impl NominatimPlace {
    fn into_reverse_info(self) -> Option<ReverseInfo> {
        let address = self.address.unwrap_or_default();
        let formatted_address = non_empty(self.display_name.as_deref())
            .or_else(|| non_empty(self.name.as_deref()))
            .or_else(|| address.composed_address())?;
        Some(ReverseInfo {
            formatted_address,
            city: address.city(),
            region: address.region(),
            country: address.country(),
            country_code: address.country_code(),
        })
    }
}

fn parse_place(value: Value) -> Option<NominatimPlace> {
    serde_json::from_value(value).ok()
}

fn parse_reverse_value(value: Value) -> Option<ReverseInfo> {
    if value.get("error").is_some() {
        return None;
    }
    parse_place(value)?.into_reverse_info()
}

fn parse_forward_value(value: Value) -> Option<ForwardInfo> {
    let places = value.as_array()?;
    for item in places {
        let Some(place) = parse_place(item.clone()) else { continue };
        let latitude = place
            .lat
            .as_deref()
            .and_then(|v| v.trim().parse::<f64>().ok());
        let longitude = place
            .lon
            .as_deref()
            .and_then(|v| v.trim().parse::<f64>().ok());
        let (Some(latitude), Some(longitude)) = (latitude, longitude) else { continue };
        let Some(info) = place.into_reverse_info() else { continue };
        return Some(ForwardInfo {
            latitude,
            longitude,
            info,
        });
    }
    None
}

/// Reverse geocodes coordinates with OpenStreetMap Nominatim, returning the
/// administrative context the map pin actually falls in.
pub async fn reverse(
    http: &Client,
    base_url: &str,
    latitude: f64,
    longitude: f64,
) -> Result<Option<ReverseInfo>, String> {
    let url = format!("{}/reverse", base_url.trim_end_matches('/'));
    let response = http
        .get(&url)
        .query(&[
            ("format", "jsonv2".to_string()),
            ("lat", format!("{latitude:.7}")),
            ("lon", format!("{longitude:.7}")),
            ("zoom", "18".to_string()),
            ("addressdetails", "1".to_string()),
            ("accept-language", "pt-BR,pt;q=0.9,en;q=0.7".to_string()),
        ])
        .timeout(GEOCODE_TIMEOUT)
        .send()
        .await
        .map_err(|err| format!("falha ao consultar o OpenStreetMap: {err}"))?;

    if !response.status().is_success() {
        return Err(format!("OpenStreetMap respondeu {}", response.status().as_u16()));
    }
    let value: Value = response
        .json()
        .await
        .map_err(|err| format!("resposta inválida do OpenStreetMap: {err}"))?;
    Ok(parse_reverse_value(value))
}

/// Forward geocodes a textual place description (used when the model named a
/// place but did not return usable coordinates).
pub async fn forward(
    http: &Client,
    base_url: &str,
    query: &str,
) -> Result<Option<ForwardInfo>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(None);
    }
    let url = format!("{}/search", base_url.trim_end_matches('/'));
    let response = http
        .get(&url)
        .query(&[
            ("format", "jsonv2".to_string()),
            ("q", query.to_string()),
            ("limit", "1".to_string()),
            ("addressdetails", "1".to_string()),
            ("accept-language", "pt-BR,pt;q=0.9,en;q=0.7".to_string()),
        ])
        .timeout(GEOCODE_TIMEOUT)
        .send()
        .await
        .map_err(|err| format!("falha ao consultar o OpenStreetMap: {err}"))?;

    if !response.status().is_success() {
        return Err(format!("OpenStreetMap respondeu {}", response.status().as_u16()));
    }
    let value: Value = response
        .json()
        .await
        .map_err(|err| format!("resposta inválida do OpenStreetMap: {err}"))?;
    Ok(parse_forward_value(value))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reverse_prefers_city_over_county() {
        let value = json!({
            "display_name": "Rua Augusta, Baixa, Lisboa, Portugal",
            "address": {
                "road": "Rua Augusta",
                "house_number": "1200",
                "city": "Lisboa",
                "county": "Grande Lisboa",
                "state": "Lisboa",
                "country": "Portugal",
                "country_code": "pt"
            }
        });
        let info = parse_reverse_value(value).unwrap();
        assert_eq!(info.formatted_address, "Rua Augusta, Baixa, Lisboa, Portugal");
        assert_eq!(info.city.as_deref(), Some("Lisboa"));
        assert_eq!(info.region.as_deref(), Some("Lisboa"));
        assert_eq!(info.country.as_deref(), Some("Portugal"));
        assert_eq!(info.country_code.as_deref(), Some("PT"));
    }

    #[test]
    fn reverse_falls_back_to_town_and_composed_address() {
        let value = json!({
            "address": {
                "road": "High Street",
                "house_number": "10",
                "town": "Oxford",
                "country": "United Kingdom",
                "country_code": "gb"
            }
        });
        let info = parse_reverse_value(value).unwrap();
        assert_eq!(info.formatted_address, "High Street, 10, Oxford, United Kingdom");
        assert_eq!(info.city.as_deref(), Some("Oxford"));
    }

    #[test]
    fn error_payload_returns_none() {
        assert!(parse_reverse_value(json!({"error": "Unable to geocode"})).is_none());
    }

    #[test]
    fn forward_picks_first_place_with_valid_numbers() {
        let value = json!([
            {"lat": "bad", "lon": "0", "display_name": "Ignorar"},
            {
                "lat": "38.7075",
                "lon": "-9.1364",
                "display_name": "Praça do Comércio, Lisboa, Portugal",
                "address": {"city": "Lisboa", "country": "Portugal", "country_code": "pt"}
            }
        ]);
        let info = parse_forward_value(value).unwrap();
        assert!((info.latitude - 38.7075).abs() < 1e-9);
        assert_eq!(info.info.city.as_deref(), Some("Lisboa"));
    }
}
