//! Dependency-free SSFT v1 codec for Stackform sprite stacks and voxels.
use std::{
    fmt,
    fs::File,
    io::{self, Read},
    path::Path,
};

const DIRECTORY_END: usize = 76;
const FRAME_ENTRY: usize = 44;
const TEXTURE_ENTRY: usize = 60;
const TEX_PREFIX: usize = 8;
pub const MAX_PAYLOAD_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_FILE_BYTES: usize = DIRECTORY_END + 8 + 4 * 8 + TEX_PREFIX + MAX_PAYLOAD_BYTES;

#[derive(Debug)]
pub enum SsError {
    Io(io::Error),
    Invalid(&'static str),
}

impl fmt::Display for SsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(err) => write!(f, "SS file: {err}"),
            Self::Invalid(reason) => write!(f, "Invalid SSFT v1 asset: {reason}"),
        }
    }
}

impl std::error::Error for SsError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io(err) => Some(err),
            Self::Invalid(_) => None,
        }
    }
}

impl From<io::Error> for SsError {
    fn from(err: io::Error) -> Self {
        Self::Io(err)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SsHeader {
    pub layer_width: u32,
    pub layer_height: u32,
    /// Cell units; divide by pixels_per_unit to obtain world units.
    pub layer_spacing: f32,
    pub pivot: [f32; 3],
    pub pixels_per_unit: f32,
}

impl SsHeader {
    fn bytes_per_layer(self) -> Result<usize, SsError> {
        if !(1..=128).contains(&self.layer_width) || !(1..=128).contains(&self.layer_height) {
            return Err(SsError::Invalid("layer dimensions out of range"));
        }
        if !(self.layer_spacing.is_finite()
            && self.layer_spacing > 0.0
            && self.pixels_per_unit.is_finite()
            && self.pixels_per_unit > 0.0
            && self.pivot.iter().all(|n| n.is_finite()))
        {
            return Err(SsError::Invalid("transform values out of range"));
        }
        Ok(self.layer_width as usize * self.layer_height as usize * 4)
    }
}

/// A validated asset with contiguous, frame-major straight RGBA8 samples.
/// Within each frame the first layer is the bottom, then each row is x-fastest.
#[derive(Clone, Debug, PartialEq)]
pub struct SsAsset {
    header: SsHeader,
    fps: u16,
    selected_frame: u16,
    frame_layer_counts: Vec<u32>,
    pixels: Vec<u8>,
}

fn u16_at(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes(bytes[offset..offset + 2].try_into().unwrap())
}

fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap())
}

fn f32_at(bytes: &[u8], offset: usize) -> f32 {
    f32::from_bits(u32_at(bytes, offset))
}

fn dir_entry(out: &mut Vec<u8>, code: [u8; 4], offset: usize, stored: usize, decoded: usize) {
    out.extend_from_slice(&code);
    for n in [offset, stored, decoded] {
        out.extend_from_slice(&(n as u32).to_le_bytes());
    }
}

fn check_timeline(
    frame_layer_counts: &[u32],
    fps: u16,
    selected_frame: u16,
) -> Result<usize, SsError> {
    if !(1..=8).contains(&frame_layer_counts.len())
        || !(1..=24).contains(&fps)
        || selected_frame as usize >= frame_layer_counts.len()
    {
        return Err(SsError::Invalid("invalid frame count, rate or selection"));
    }
    if frame_layer_counts.iter().any(|n| !(1..=128).contains(n)) {
        return Err(SsError::Invalid("pose layer count out of range"));
    }
    Ok(frame_layer_counts.iter().map(|&count| count as usize).sum())
}

impl SsAsset {
    /// Construct an asset from raw RGBA8 without changing any channel values.
    pub fn from_rgba(
        header: SsHeader,
        fps: u16,
        selected_frame: u16,
        frame_layer_counts: Vec<u32>,
        pixels: Vec<u8>,
    ) -> Result<Self, SsError> {
        let layer_bytes = header.bytes_per_layer()?;
        let layers = check_timeline(&frame_layer_counts, fps, selected_frame)?;
        if pixels.len() != layers * layer_bytes {
            return Err(SsError::Invalid(
                "RGBA byte count does not match dimensions and layers",
            ));
        }
        Ok(Self {
            header,
            fps,
            selected_frame,
            frame_layer_counts,
            pixels,
        })
    }

    pub fn from_file(path: impl AsRef<Path>) -> Result<Self, SsError> {
        let file = File::open(path)?;
        let len = file.metadata()?.len();
        if len > MAX_FILE_BYTES as u64 {
            return Err(SsError::Invalid("file exceeds v1 maximum size"));
        }
        let mut bytes = Vec::new();
        file.take((MAX_FILE_BYTES + 1) as u64)
            .read_to_end(&mut bytes)?;
        Self::from_bytes(&bytes)
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, SsError> {
        if !(DIRECTORY_END..=MAX_FILE_BYTES).contains(&bytes.len()) {
            return Err(SsError::Invalid("file size out of range"));
        }
        if &bytes[..4] != b"SSFT" || u16_at(bytes, 4) != 1 {
            return Err(SsError::Invalid("unsupported magic or version"));
        }
        let flags = u16_at(bytes, 6);
        if flags & !1 != 0 {
            return Err(SsError::Invalid("unknown flags"));
        }
        let header = SsHeader {
            layer_width: u32_at(bytes, 8),
            layer_height: u32_at(bytes, 12),
            layer_spacing: f32_at(bytes, 20),
            pivot: [f32_at(bytes, 24), f32_at(bytes, 28), f32_at(bytes, 32)],
            pixels_per_unit: f32_at(bytes, 36),
        };
        let layer_bytes = header.bytes_per_layer()?;
        let layers = u32_at(bytes, 16);
        if !(1..=1024).contains(&layers) {
            return Err(SsError::Invalid("total layer count out of range"));
        }
        if u32_at(bytes, 40) != 2
            || &bytes[FRAME_ENTRY..FRAME_ENTRY + 4] != b"FRMS"
            || &bytes[TEXTURE_ENTRY..TEXTURE_ENTRY + 4] != b"TEXS"
        {
            return Err(SsError::Invalid(
                "missing or noncanonical section directory",
            ));
        }
        let frame_bytes = u32_at(bytes, FRAME_ENTRY + 8) as usize;
        if u32_at(bytes, FRAME_ENTRY + 4) as usize != DIRECTORY_END
            || !(12..=40).contains(&frame_bytes)
            || u32_at(bytes, FRAME_ENTRY + 12) as usize != frame_bytes
        {
            return Err(SsError::Invalid("invalid frame section offset or length"));
        }
        let tex_start = DIRECTORY_END + frame_bytes;
        let payload_bytes = layers as usize * layer_bytes;
        if u32_at(bytes, TEXTURE_ENTRY + 4) as usize != tex_start
            || u32_at(bytes, TEXTURE_ENTRY + 8) as usize != TEX_PREFIX + payload_bytes
            || u32_at(bytes, TEXTURE_ENTRY + 12) as usize != payload_bytes
            || bytes.len() != tex_start + TEX_PREFIX + payload_bytes
        {
            return Err(SsError::Invalid(
                "invalid texture offset, encoded size, or decoded size",
            ));
        }
        let frame_count = u32_at(bytes, DIRECTORY_END) as usize;
        if !(1..=8).contains(&frame_count)
            || frame_bytes != 8 + 4 * frame_count
            || (flags == 1) != (frame_count > 1)
        {
            return Err(SsError::Invalid(
                "frame section size or animation flag mismatch",
            ));
        }
        let fps = u16_at(bytes, DIRECTORY_END + 4);
        let selected_frame = u16_at(bytes, DIRECTORY_END + 6);
        let frame_layer_counts: Vec<_> = (0..frame_count)
            .map(|index| u32_at(bytes, DIRECTORY_END + 8 + index * 4))
            .collect();
        if check_timeline(&frame_layer_counts, fps, selected_frame)? != layers as usize {
            return Err(SsError::Invalid("total layers do not match frame depths"));
        }
        if u16_at(bytes, tex_start) != 1
            || u16_at(bytes, tex_start + 2) != 0
            || u32_at(bytes, tex_start + 4) != 0
        {
            return Err(SsError::Invalid(
                "unsupported texture encoding, compression or reserved value",
            ));
        }
        let pixels = bytes[tex_start + TEX_PREFIX..].to_vec();
        Ok(Self {
            header,
            fps,
            selected_frame,
            frame_layer_counts,
            pixels,
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let frame_bytes = 8 + 4 * self.frame_layer_counts.len();
        let tex_start = DIRECTORY_END + frame_bytes;
        let payload_bytes = self.pixels.len();
        let mut bytes = Vec::with_capacity(tex_start + TEX_PREFIX + payload_bytes);
        bytes.extend_from_slice(b"SSFT");
        bytes.extend_from_slice(&1_u16.to_le_bytes());
        bytes.extend_from_slice(&self.flags().to_le_bytes());
        for n in [
            self.header.layer_width,
            self.header.layer_height,
            self.layer_count(),
        ] {
            bytes.extend_from_slice(&n.to_le_bytes());
        }
        bytes.extend_from_slice(&self.header.layer_spacing.to_le_bytes());
        for n in self.header.pivot {
            bytes.extend_from_slice(&n.to_le_bytes());
        }
        bytes.extend_from_slice(&self.header.pixels_per_unit.to_le_bytes());
        bytes.extend_from_slice(&2_u32.to_le_bytes());
        dir_entry(
            &mut bytes,
            *b"FRMS",
            DIRECTORY_END,
            frame_bytes,
            frame_bytes,
        );
        dir_entry(
            &mut bytes,
            *b"TEXS",
            tex_start,
            TEX_PREFIX + payload_bytes,
            payload_bytes,
        );
        bytes.extend_from_slice(&(self.frame_layer_counts.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&self.fps.to_le_bytes());
        bytes.extend_from_slice(&self.selected_frame.to_le_bytes());
        for count in &self.frame_layer_counts {
            bytes.extend_from_slice(&count.to_le_bytes());
        }
        bytes.extend_from_slice(&1_u16.to_le_bytes());
        bytes.extend_from_slice(&0_u16.to_le_bytes());
        bytes.extend_from_slice(&0_u32.to_le_bytes());
        bytes.extend_from_slice(&self.pixels);
        bytes
    }

    pub fn to_file(&self, path: impl AsRef<Path>) -> Result<(), SsError> {
        std::fs::write(path, self.to_bytes())?;
        Ok(())
    }

    pub fn version(&self) -> u16 {
        1
    }
    pub fn flags(&self) -> u16 {
        if self.frame_layer_counts.len() > 1 {
            1
        } else {
            0
        }
    }
    pub fn header(&self) -> &SsHeader {
        &self.header
    }
    pub fn fps(&self) -> u16 {
        self.fps
    }
    pub fn selected_frame(&self) -> usize {
        self.selected_frame as usize
    }
    pub fn layer_count(&self) -> u32 {
        self.frame_layer_counts.iter().sum()
    }
    pub fn frame_layer_counts(&self) -> &[u32] {
        &self.frame_layer_counts
    }
    pub fn rgba(&self) -> &[u8] {
        &self.pixels
    }

    /// Get all layers in the specified frame, starting at the bottom.
    pub fn frame_rgba(&self, frame: usize) -> Option<&[u8]> {
        let count = *self.frame_layer_counts.get(frame)? as usize;
        let base = self.frame_layer_counts[..frame]
            .iter()
            .map(|&count| count as usize)
            .sum::<usize>();
        let stride = self.header.layer_width as usize * self.header.layer_height as usize * 4;
        Some(&self.pixels[base * stride..(base + count) * stride])
    }

    /// Get one contiguous RGBA8 layer without allocation.
    pub fn layer_rgba(&self, frame: usize, layer: usize) -> Option<&[u8]> {
        if layer >= *self.frame_layer_counts.get(frame)? as usize {
            return None;
        }
        let stride = self.header.layer_width as usize * self.header.layer_height as usize * 4;
        Some(&self.frame_rgba(frame)?[layer * stride..(layer + 1) * stride])
    }

    /// RGBA at (x, y, z), with x right, y down and z upward from the bottom layer.
    pub fn rgba_at(&self, frame: usize, x: u32, y: u32, z: usize) -> Option<[u8; 4]> {
        if x >= self.header.layer_width || y >= self.header.layer_height {
            return None;
        }
        let layer = self.layer_rgba(frame, z)?;
        let at = (y * self.header.layer_width + x) as usize * 4;
        layer[at..at + 4].try_into().ok()
    }
}
