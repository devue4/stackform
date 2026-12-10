//! File bridge for cross-language conformance tests.
use stackform_ss::{SsAsset, SsHeader};
use std::{env, error::Error, ffi::OsStr};

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    match args.as_slice() {
        [command, input, output] if command.as_os_str() == OsStr::new("rewrite") => {
            SsAsset::from_file(input)?.to_file(output)?;
        }
        [command, output] if command.as_os_str() == OsStr::new("fixture") => {
            let mut pixels: Vec<_> = (0..144).map(|i| ((i * 73 + 11) & 255) as u8).collect();
            pixels[..12].copy_from_slice(&[31, 62, 93, 0, 17, 34, 51, 128, 255, 0, 88, 255]);
            SsAsset::from_rgba(
                SsHeader {
                    layer_width: 3,
                    layer_height: 2,
                    layer_spacing: 1.25,
                    pivot: [1.5, -0.25, 2.0],
                    pixels_per_unit: 16.0,
                },
                11,
                1,
                vec![2, 1, 3],
                pixels,
            )?
            .to_file(output)?;
        }
        _ => return Err("usage: ss-bridge fixture OUTPUT | rewrite INPUT OUTPUT".into()),
    }
    Ok(())
}
