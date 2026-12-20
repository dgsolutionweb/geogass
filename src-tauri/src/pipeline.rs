use std::time::Instant;

use chrono::{SecondsFormat, Utc};
use reqwest::Client;
use uuid::Uuid;

use crate::geocode;
use crate::models::{
    AnalysisResult, MapContext, ProgressEvent, ResolvedLocation, WindowInfo,
};
use crate::openrouter::{self, ModelCallResult};

pub struct PipelineInput<'a> {
    pub http: &'a Client,
    pub openrouter_base: &'a str,
    pub nominatim_base: &'a str,
    pub api_key: &'a str,
    pub model: &'a str,
    pub window: &'a WindowInfo,
    pub image_data_url: &'a str,
}

fn push_unique(list: &mut Vec<String>, value: String) {
    if !value.is_empty() && !list.iter().any(|item| item == &value) {
        list.push(value);
    }
}

fn joined(parts: &[&str], separator: &str) -> String {
    parts
        .iter()
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(separator)
}

fn valid_coords(latitude: Option<f64>, longitude: Option<f64>) -> Option<(f64, f64)> {
    let (lat, lon) = (latitude?, longitude?);
    if !lat.is_finite() || !lon.is_finite() {
        return None;
    }
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return None;
    }
    if lat.abs() < 0.0001 && lon.abs() < 0.0001 {
        return None;
    }
    Some((lat, lon))
}

fn model_label(model: &str) -> String {
    openrouter::curated_model(model)
        .map(|m| m.name)
        .unwrap_or_else(|| model.to_string())
}

/// Runs the full second half of the analysis: OCR + geolocation with the vision
/// model, OpenStreetMap validation/fallback, and result assembly.
pub async fn run_analysis<F>(input: PipelineInput<'_>, on_progress: F) -> Result<AnalysisResult, String>
where
    F: Fn(ProgressEvent),
{
    let started = Instant::now();

    on_progress(ProgressEvent {
        stage: "ocr".to_string(),
        title: "Lendo textos e pistas".to_string(),
        detail: format!("OCR e geolocalização com {}", model_label(input.model)),
    });

    let ModelCallResult { analysis, usage } = openrouter::analyze_with_model(
        input.http,
        input.openrouter_base,
        input.api_key,
        input.model,
        input.image_data_url,
        input.window,
    )
    .await?;

    let mut located = analysis.located;
    let mut latitude = analysis.latitude;
    let mut longitude = analysis.longitude;
    let mut place_name = analysis.place_name.clone();
    let mut city = analysis.city.clone();
    let mut region = analysis.region.clone();
    let mut country = analysis.country.clone();
    let mut country_code = analysis.country_code.clone();
    let mut precision = analysis.precision.clone();
    let mut confidence = analysis.confidence;
    let mut limitations = analysis.limitations.clone();
    let mut geocode_status = "none".to_string();
    let mut map_context: Option<MapContext> = None;

    if located {
        let coords = valid_coords(latitude, longitude);
        if let Some((lat, lon)) = coords {
            latitude = Some(lat);
            longitude = Some(lon);
            on_progress(ProgressEvent {
                stage: "geocoding".to_string(),
                title: "Confirmando o local no mapa".to_string(),
                detail: "Cruzando as coordenadas com o OpenStreetMap".to_string(),
            });

            match geocode::reverse(input.http, input.nominatim_base, lat, lon).await {
                Ok(Some(reverse_info)) => {
                    let mismatch = !country_code.is_empty()
                        && reverse_info
                            .country_code
                            .as_deref()
                            .is_some_and(|cc| !cc.eq_ignore_ascii_case(&country_code));

                    if city.is_empty() {
                        city = reverse_info.city.clone().unwrap_or_default();
                    }
                    if region.is_empty() {
                        region = reverse_info.region.clone().unwrap_or_default();
                    }
                    if country.is_empty() {
                        country = reverse_info.country.clone().unwrap_or_default();
                    }
                    if country_code.is_empty() {
                        country_code = reverse_info.country_code.clone().unwrap_or_default();
                    }

                    if mismatch {
                        geocode_status = "mismatch".to_string();
                        confidence *= 0.65;
                        let reverse_city = reverse_info.city.clone().unwrap_or_default();
                        let reverse_country = reverse_info.country.clone().unwrap_or_default();
                        let pointed = joined(&[&reverse_city, &reverse_country], ", ");
                        let claimed = joined(&[&city, &country], ", ");
                        if !pointed.is_empty() && !claimed.is_empty() {
                            push_unique(
                                &mut limitations,
                                format!(
                                    "As coordenadas do pin ficam em {pointed}, mas o modelo indicou {claimed}. Confira as pistas antes de confiar no pin."
                                ),
                            );
                        }
                    } else {
                        geocode_status = "validated".to_string();
                    }

                    map_context = Some(MapContext {
                        formatted_address: reverse_info.formatted_address,
                        reverse_city: reverse_info.city,
                        reverse_region: reverse_info.region,
                        reverse_country: reverse_info.country,
                        reverse_country_code: reverse_info.country_code,
                    });
                }
                Ok(None) => {
                    geocode_status = "unverified".to_string();
                    push_unique(
                        &mut limitations,
                        "O OpenStreetMap não reconheceu um endereço nessas coordenadas; o pin usa apenas a estimativa do modelo.".to_string(),
                    );
                }
                Err(_) => {
                    geocode_status = "unavailable".to_string();
                    push_unique(
                        &mut limitations,
                        "Não foi possível validar o endereço no OpenStreetMap agora; o pin usa as coordenadas estimadas pelo modelo.".to_string(),
                    );
                }
            }
        } else {
            located = false;
            latitude = None;
            longitude = None;
        }
    }

    if !located {
        latitude = None;
        longitude = None;
        let query = joined(&[&place_name, &city, &region, &country], ", ");

        on_progress(ProgressEvent {
            stage: "geocoding".to_string(),
            title: "Procurando o lugar no mapa".to_string(),
            detail: if query.is_empty() {
                "Sem um lugar nomeado para buscar no OpenStreetMap".to_string()
            } else {
                format!("Buscando \"{}\" no OpenStreetMap", query)
            },
        });

        if !query.is_empty() {
            match geocode::forward(input.http, input.nominatim_base, &query).await {
                Ok(Some(found)) => {
                    located = true;
                    latitude = Some(found.latitude);
                    longitude = Some(found.longitude);
                    geocode_status = "geocoded".to_string();

                    if city.is_empty() {
                        city = found.info.city.clone().unwrap_or_default();
                    }
                    if region.is_empty() {
                        region = found.info.region.clone().unwrap_or_default();
                    }
                    if country.is_empty() {
                        country = found.info.country.clone().unwrap_or_default();
                    }
                    if country_code.is_empty() {
                        country_code = found.info.country_code.clone().unwrap_or_default();
                    }
                    if place_name.is_empty() {
                        place_name = query.clone();
                    }
                    if precision == "unknown" {
                        precision = if found.info.city.is_some() {
                            "city".to_string()
                        } else {
                            "region".to_string()
                        };
                    }

                    map_context = Some(MapContext {
                        formatted_address: found.info.formatted_address,
                        reverse_city: found.info.city,
                        reverse_region: found.info.region,
                        reverse_country: found.info.country,
                        reverse_country_code: found.info.country_code,
                    });
                    push_unique(
                        &mut limitations,
                        format!(
                            "O modelo não retornou coordenadas; o pin foi posicionado pelo OpenStreetMap para \"{query}\". Pode ser um ponto aproximado."
                        ),
                    );
                }
                Ok(None) => {
                    geocode_status = "none".to_string();
                    push_unique(
                        &mut limitations,
                        format!(
                            "O OpenStreetMap não encontrou \"{query}\"; o lugar ficou sem pin no mapa."
                        ),
                    );
                }
                Err(_) => {
                    geocode_status = "unavailable".to_string();
                    push_unique(
                        &mut limitations,
                        "Não foi possível consultar o OpenStreetMap agora para posicionar o lugar citado.".to_string(),
                    );
                }
            }
        }
    }

    if !located {
        confidence = confidence.min(0.45);
    }
    confidence = (confidence.clamp(0.0, 1.0) * 1000.0).round() / 1000.0;

    let summary = if analysis.summary.is_empty() {
        if located {
            let name = joined(&[&place_name, &city, &country], ", ");
            if name.is_empty() {
                "Local identificado no mapa.".to_string()
            } else {
                format!("Local provável: {name}.")
            }
        } else {
            "Não foi possível determinar o local com segurança a partir deste print.".to_string()
        }
    } else {
        analysis.summary.clone()
    };

    let id = Uuid::new_v4().simple().to_string();
    let elapsed_ms = started.elapsed().as_millis() as u64;

    Ok(AnalysisResult {
        id,
        created_at: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
        elapsed_ms,
        window: input.window.clone(),
        model: input.model.to_string(),
        screenshot: input.image_data_url.to_string(),
        ocr_text: analysis.ocr_text,
        summary,
        location: ResolvedLocation {
            located,
            place_name,
            city,
            region,
            country,
            country_code,
            latitude: if located { latitude } else { None },
            longitude: if located { longitude } else { None },
            confidence,
            precision,
            geocode_status,
            map_context,
        },
        evidence: analysis.evidence,
        alternatives: analysis.alternatives,
        limitations,
        usage,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;
    use std::time::Duration;

    use serde_json::{Value, json};

    #[derive(Debug, Clone)]
    struct CapturedRequest {
        path: String,
        headers: HashMap<String, String>,
        body: Vec<u8>,
    }

    fn read_request(stream: &mut std::net::TcpStream) -> CapturedRequest {
        let mut raw = Vec::new();
        let mut buffer = [0u8; 4096];
        let header_end;
        loop {
            let read = stream.read(&mut buffer).expect("read request");
            if read == 0 {
                panic!("connection closed before headers");
            }
            raw.extend_from_slice(&buffer[..read]);
            if let Some(position) = raw.windows(4).position(|window| window == b"\r\n\r\n") {
                header_end = position + 4;
                break;
            }
        }
        let head = String::from_utf8_lossy(&raw[..header_end]).to_string();
        let mut lines = head.split("\r\n");
        let first_line = lines.next().unwrap_or_default();
        let path = first_line.split_whitespace().nth(1).unwrap_or("/").to_string();
        let mut headers = HashMap::new();
        for line in lines {
            if let Some((name, value)) = line.split_once(':') {
                headers.insert(name.trim().to_lowercase(), value.trim().to_string());
            }
        }
        let content_length = headers
            .get("content-length")
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(0);
        while raw.len() < header_end + content_length {
            let read = stream.read(&mut buffer).expect("read body");
            if read == 0 {
                break;
            }
            raw.extend_from_slice(&buffer[..read]);
        }
        CapturedRequest {
            path,
            headers,
            body: raw[header_end..header_end + content_length].to_vec(),
        }
    }

    fn start_mock_server(
        replies: Vec<(u16, String)>,
    ) -> (String, Arc<Mutex<Vec<CapturedRequest>>>, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
        let address = listener.local_addr().unwrap();
        listener.set_nonblocking(true).unwrap();
        let captured = Arc::new(Mutex::new(Vec::new()));
        let captured_for_thread = captured.clone();

        let handle = thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(6);
            let mut served = 0;
            while served < replies.len() && Instant::now() < deadline {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        stream.set_nonblocking(false).unwrap();
                        stream
                            .set_read_timeout(Some(Duration::from_secs(2)))
                            .unwrap();
                        let request = read_request(&mut stream);
                        let (status, body) = &replies[served];
                        let reason = if *status == 200 { "OK" } else { "Error" };
                        let response = format!(
                            "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = stream.write_all(response.as_bytes());
                        let _ = stream.flush();
                        captured_for_thread.lock().unwrap().push(request);
                        served += 1;
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });

        (format!("http://{address}"), captured, handle)
    }

    fn chat_reply(content: &str) -> String {
        let body = json!({
            "id": "gen-test",
            "choices": [{
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": content}
            }],
            "usage": {"prompt_tokens": 2000, "completion_tokens": 500, "total_tokens": 2500, "cost": 0.0015}
        });
        serde_json::to_string(&body).unwrap()
    }

    fn analysis_json(overrides: Value) -> String {
        let mut base = json!({
            "ocr_text": "Rua Augusta, 1200\nLisboa",
            "located": true,
            "place_name": "Rua Augusta",
            "city": "Lisboa",
            "region": "Lisboa",
            "country": "Portugal",
            "country_code": "PT",
            "latitude": 38.7106,
            "longitude": -9.1369,
            "confidence": 0.86,
            "precision": "street",
            "summary": "O print aponta para Lisboa.",
            "evidence": [{"clue": "Rua Augusta, 1200", "kind": "text", "why": "Endereço explícito."}],
            "alternatives": [],
            "limitations": []
        });
        for (key, value) in overrides.as_object().unwrap() {
            base[key] = value.clone();
        }
        serde_json::to_string(&base).unwrap()
    }

    fn reverse_reply(city: &str, country: &str, country_code: &str) -> String {
        json!({
            "display_name": format!("Rua Augusta, {city}, {country}"),
            "address": {"city": city, "state": city, "country": country, "country_code": country_code}
        })
        .to_string()
    }

    fn fixture_window() -> WindowInfo {
        WindowInfo {
            id: 42,
            title: "48 horas em Lisboa".into(),
            app_name: "Google Chrome".into(),
            browser: "chrome".into(),
            width: 1440,
            height: 900,
        }
    }

    async fn run(base_url: &str, model: &str) -> (AnalysisResult, Vec<ProgressEvent>) {
        let http = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let window = fixture_window();
        let events = Arc::new(Mutex::new(Vec::new()));
        let events_for_progress = events.clone();
        let openrouter_base = format!("{base_url}/api/v1");
        let input = PipelineInput {
            http: &http,
            openrouter_base: &openrouter_base,
            nominatim_base: base_url,
            api_key: "sk-or-v1-test-key",
            model,
            window: &window,
            image_data_url: "data:image/jpeg;base64,AAAA",
        };
        let result = run_analysis(input, move |event| {
            events_for_progress.lock().unwrap().push(event);
        })
        .await
        .expect("pipeline should succeed");
        let events = events.lock().unwrap().clone();
        (result, events)
    }

    #[tokio::test]
    async fn validates_coordinates_and_sends_expected_request() {
        let (base, captured, handle) = start_mock_server(vec![
            (200, chat_reply(&analysis_json(json!({})))),
            (200, reverse_reply("Lisboa", "Portugal", "pt")),
        ]);

        let (result, events) = run(&base, "google/gemini-3.1-flash-lite").await;
        handle.join().unwrap();
        let requests = captured.lock().unwrap().clone();

        assert_eq!(result.location.geocode_status, "validated");
        assert!(result.location.located);
        assert_eq!(result.location.city, "Lisboa");
        assert_eq!(result.location.country_code, "PT");
        assert_eq!(result.location.latitude, Some(38.7106));
        assert_eq!(result.location.map_context.as_ref().unwrap().reverse_city.as_deref(), Some("Lisboa"));
        assert_eq!(result.usage.as_ref().unwrap().total_tokens, Some(2500));
        assert_eq!(result.usage.as_ref().unwrap().cost_usd, Some(0.0015));
        assert_eq!(events.iter().map(|e| e.stage.as_str()).collect::<Vec<_>>(), vec!["ocr", "geocoding"]);

        assert_eq!(requests.len(), 2);
        assert_eq!(requests[0].path, "/api/v1/chat/completions");
        assert_eq!(requests[0].headers.get("authorization").map(String::as_str), Some("Bearer sk-or-v1-test-key"));
        let chat_body: Value = serde_json::from_slice(&requests[0].body).unwrap();
        assert_eq!(chat_body["model"], "google/gemini-3.1-flash-lite");
        assert_eq!(chat_body["response_format"]["type"], "json_schema");
        assert_eq!(chat_body["response_format"]["json_schema"]["strict"], true);
        assert_eq!(chat_body["messages"][1]["content"][1]["image_url"]["url"], "data:image/jpeg;base64,AAAA");
        assert_eq!(chat_body["usage"]["include"], true);

        assert!(requests[1].path.starts_with("/reverse?"));
        assert!(requests[1].path.contains("lat=38.7106000"));
        assert!(requests[1].path.contains("lon=-9.1369000"));
    }

    #[tokio::test]
    async fn falls_back_when_model_rejects_json_schema() {
        let (base, captured, handle) = start_mock_server(vec![
            (
                400,
                json!({"error": {"message": "response_format json_schema is not supported by this model"}}).to_string(),
            ),
            (200, chat_reply(&analysis_json(json!({})))),
            (200, reverse_reply("Lisboa", "Portugal", "pt")),
        ]);

        let (result, _events) = run(&base, "custom/loose-model").await;
        handle.join().unwrap();
        let requests = captured.lock().unwrap().clone();

        assert_eq!(requests.len(), 3);
        let first: Value = serde_json::from_slice(&requests[0].body).unwrap();
        let second: Value = serde_json::from_slice(&requests[1].body).unwrap();
        assert_eq!(first["response_format"]["type"], "json_schema");
        assert_eq!(second["response_format"]["type"], "json_object");
        assert_eq!(result.model, "custom/loose-model");
        assert_eq!(result.location.geocode_status, "validated");
    }

    #[tokio::test]
    async fn forward_geocodes_when_model_gives_no_coordinates() {
        let analysis = analysis_json(json!({
            "located": false,
            "place_name": "Praça do Comércio",
            "city": "Lisboa",
            "region": "",
            "country": "Portugal",
            "country_code": "PT",
            "latitude": 0,
            "longitude": 0,
            "confidence": 0.62,
            "precision": "unknown",
            "summary": ""
        }));
        let search = json!([{
            "lat": "38.7075",
            "lon": "-9.1364",
            "display_name": "Praça do Comércio, Lisboa, Portugal",
            "address": {"city": "Lisboa", "country": "Portugal", "country_code": "pt"}
        }])
        .to_string();
        let (base, captured, handle) = start_mock_server(vec![(200, chat_reply(&analysis)), (200, search)]);

        let (result, _events) = run(&base, "google/gemini-2.5-flash-lite").await;
        handle.join().unwrap();
        let requests = captured.lock().unwrap().clone();

        assert_eq!(requests.len(), 2);
        assert!(requests[1].path.starts_with("/search?"));
        assert!(requests[1].path.contains("q=Pra%C3%A7a+do+Com%C3%A9rcio%2C+Lisboa%2C+Portugal"));
        assert!(result.location.located);
        assert_eq!(result.location.geocode_status, "geocoded");
        assert_eq!(result.location.precision, "city");
        assert_eq!(result.location.latitude, Some(38.7075));
        assert_eq!(result.location.longitude, Some(-9.1364));
        assert!((result.location.confidence - 0.62).abs() < 1e-9);
        assert!(result.summary.contains("Praça do Comércio"));
        assert!(result.limitations.iter().any(|l| l.contains("OpenStreetMap")));
    }

    #[tokio::test]
    async fn flags_country_mismatch_and_lowers_confidence() {
        let analysis = analysis_json(json!({
            "city": "Lisboa",
            "country": "Brasil",
            "country_code": "BR",
            "confidence": 0.8,
            "precision": "city"
        }));
        let (base, _captured, handle) = start_mock_server(vec![
            (200, chat_reply(&analysis)),
            (200, reverse_reply("Lisboa", "Portugal", "pt")),
        ]);

        let (result, _events) = run(&base, "google/gemini-3.1-flash-lite").await;
        handle.join().unwrap();

        assert_eq!(result.location.geocode_status, "mismatch");
        assert!((result.location.confidence - 0.52).abs() < 1e-9);
        assert_eq!(
            result.location.map_context.as_ref().unwrap().reverse_country.as_deref(),
            Some("Portugal")
        );
        let warning = result.limitations.iter().find(|l| l.contains("Brasil")).expect("mismatch warning");
        assert!(warning.contains("Portugal"));
    }
}
