use super::*;

#[test]
fn pipewire_props_includes_stable_identity_and_optional_rate() {
    let props_with_rate = format_pipewire_props(96000);
    assert!(props_with_rate.contains(r#""node.latency":"1024/48000""#));
    assert!(props_with_rate.contains(r#""node.rate":"1/96000""#));
    assert!(props_with_rate.contains(r#""application.id":"io.github.epower233.splayerncm""#));
    assert!(props_with_rate.contains(r#""application.name":"SPlayer NCM""#));
    assert!(props_with_rate.contains(r#""application.icon-name":"io.github.epower233.splayerncm""#));
    assert!(props_with_rate.contains(r#""media.name":"Playback""#));

    let props_without_rate = format_pipewire_props(0);
    assert!(!props_without_rate.contains("node.rate"));
    assert!(props_without_rate.contains(r#""application.id":"io.github.epower233.splayerncm""#));
    assert!(props_without_rate.contains(r#""application.name":"SPlayer NCM""#));
    assert!(
        props_without_rate.contains(r#""application.icon-name":"io.github.epower233.splayerncm""#)
    );
    assert!(props_without_rate.contains(r#""media.name":"Playback""#));
}
