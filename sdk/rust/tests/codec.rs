use stackform_ss::{SsAsset, SsHeader, MAX_FILE_BYTES};

fn sample() -> SsAsset {
    SsAsset::from_rgba(
        SsHeader {
            layer_width: 2,
            layer_height: 1,
            layer_spacing: 1.25,
            pivot: [1.0, 0.5, -2.0],
            pixels_per_unit: 16.0,
        },
        12,
        1,
        vec![2, 1],
        vec![
            10, 20, 30, 0, 80, 40, 20, 128, // pose 0 bottom
            140, 120, 255, 255, 13, 99, 53, 64, // pose 0 top
            200, 20, 0, 255, 3, 5, 8, 0, // pose 1 bottom
        ],
    )
    .unwrap()
}

#[test]
fn animated_roundtrip_keeps_metadata_bottom_order_and_raw_alpha() {
    let asset = sample();
    let bytes = asset.to_bytes();
    assert_eq!(&bytes[..8], b"SSFT\x01\x00\x01\x00");
    assert_eq!(&bytes[8..20], &[2, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0]);
    assert_eq!(&bytes[44..48], b"FRMS");
    assert_eq!(&bytes[60..64], b"TEXS");
    let decoded = SsAsset::from_bytes(&bytes).unwrap();
    assert_eq!(decoded, asset);
    assert_eq!(decoded.layer_count(), 3);
    assert_eq!(decoded.frame_layer_counts(), [2, 1]);
    assert_eq!(decoded.selected_frame(), 1);
    assert_eq!(decoded.header().pivot, [1.0, 0.5, -2.0]);
    assert_eq!(decoded.rgba_at(0, 0, 0, 0), Some([10, 20, 30, 0]));
    assert_eq!(decoded.rgba_at(0, 1, 0, 1), Some([13, 99, 53, 64]));
    assert_eq!(
        decoded.layer_rgba(1, 0),
        Some(&[200, 20, 0, 255, 3, 5, 8, 0][..])
    );
    assert!(decoded.rgba_at(0, 2, 0, 0).is_none());
    assert!(decoded.layer_rgba(1, 1).is_none());
    assert!(decoded.frame_rgba(2).is_none());
}

#[test]
fn static_and_invalid_constructor_inputs() {
    let header = *sample().header();
    let still = SsAsset::from_rgba(header, 8, 0, vec![1], vec![0; 8]).unwrap();
    let bytes = still.to_bytes();
    assert_eq!(&bytes[6..8], &[0, 0]);
    assert_eq!(SsAsset::from_bytes(&bytes).unwrap(), still);
    assert!(SsAsset::from_rgba(header, 0, 0, vec![1], vec![0; 8]).is_err());
    assert!(SsAsset::from_rgba(header, 8, 1, vec![1], vec![0; 8]).is_err());
    assert!(SsAsset::from_rgba(header, 8, 0, vec![1], vec![0; 7]).is_err());
    assert!(SsAsset::from_rgba(
        SsHeader {
            pixels_per_unit: f32::NAN,
            ..header
        },
        8,
        0,
        vec![1],
        vec![0; 8]
    )
    .is_err());
}

#[test]
fn rejects_truncation_and_invalid_headers_and_sections() {
    let bytes = sample().to_bytes();
    for end in 0..bytes.len() {
        assert!(
            SsAsset::from_bytes(&bytes[..end]).is_err(),
            "accepted length {end}"
        );
    }

    // Mutations keep the remaining bytes intact, so each field must be checked.
    for (offset, replacement) in [
        (0, 0),     // wrong magic
        (4, 2),     // unsupported version
        (6, 2),     // unknown flags
        (6, 0),     // animation flag mismatch
        (8, 0),     // width
        (12, 0),    // height
        (16, 0),    // total layers
        (23, 0x7f), // infinite spacing
        (27, 0x7f), // infinite pivot
        (39, 0x7f), // infinite scale
        (40, 3),    // section count
        (44, 0),    // unknown FRMS section
        (48, 0),    // frame offset points into header
        (52, 40),   // frame stored size
        (56, 8),    // frame decoded size
        (60, 0),    // unknown TEXS section
        (64, 76),   // overlap
        (64, 93),   // gap
        (68, 255),  // texture stored size
        (72, 1),    // texture decoded size
        (76, 0),    // frame count
        (80, 25),   // FPS
        (82, 2),    // selection
        (84, 3),    // incorrect sum
        (88, 129),  // oversized frame
        (92, 2),    // unsupported encoding
        (94, 1),    // unsupported compression
        (96, 1),    // texture reserved field
    ] {
        let mut bad = bytes.clone();
        bad[offset] = replacement;
        assert!(
            SsAsset::from_bytes(&bad).is_err(),
            "accepted mutation at {offset}"
        );
    }
    let mut bad = bytes;
    bad.push(0);
    assert!(SsAsset::from_bytes(&bad).is_err(), "accepted trailing data");
}

#[test]
fn from_file_needs_no_parameters_and_rejects_oversized_input() {
    let path = std::env::temp_dir().join(format!("stackform-ss-test-{}.ss", std::process::id()));
    let asset = sample();
    asset.to_file(&path).unwrap();
    let decoded = SsAsset::from_file(&path);
    std::fs::OpenOptions::new()
        .write(true)
        .open(&path)
        .unwrap()
        .set_len(MAX_FILE_BYTES as u64 + 1)
        .unwrap();
    let oversized = SsAsset::from_file(&path);
    std::fs::remove_file(path).unwrap();
    assert_eq!(decoded.unwrap(), asset);
    assert!(oversized.is_err());
}
