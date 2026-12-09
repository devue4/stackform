// Optional browser/Canvas 2D example. The editor does not depend on this module.
function integer(value, max) {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

export async function loadStackAnimation(project) {
  if (project?.format !== "stackform" || project.version !== 1) {
    throw new Error("Expected a Stackform v1 project");
  }
  const { width, height, animation } = project;
  if (!integer(width, 128) || !integer(height, 128)) {
    throw new Error("Invalid slice dimensions");
  }

  let sources = [project];
  let fps = 8;
  if (animation !== undefined) {
    if (!Array.isArray(animation?.frames) || !integer(animation.frames.length, 8) ||
        !Number.isInteger(animation.selected) || animation.selected < 0 ||
        animation.selected >= animation.frames.length || animation.frames[animation.selected] !== null ||
        !integer(animation.fps, 24)) {
      throw new Error("Invalid animation timeline");
    }
    sources = animation.frames.map((frame, i) => i === animation.selected ? project : frame);
    fps = animation.fps;
  }

  for (const frame of sources) {
    if (!integer(frame?.count, 128) || typeof frame.sheet !== "string" ||
        !frame.sheet.startsWith("data:image/png;base64,") || frame.sheet.length > 12 * 1024 * 1024) {
      throw new Error("Invalid embedded slice strip");
    }
  }

  const frames = [];
  for (const { count, sheet } of sources) {
    const image = new Image();
    image.src = sheet;
    await image.decode();
    if (image.naturalWidth !== width * count || image.naturalHeight !== height) {
      throw new Error("Slice strip dimensions do not match the project");
    }
    frames.push({ count, image });
  }
  return { width, height, fps, frames };
}

// Bottom-to-top slice source rectangles, with no resampling or padding.
export function sliceRect(clip, z) {
  return [z * clip.width, 0, clip.width, clip.height];
}

// Pass elapsed milliseconds from a monotonic clock (for example requestAnimationFrame).
export function frameAt(clip, elapsedMs) {
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const frameMs = 1000 / clip.fps;
  const loopMs = frameMs * clip.frames.length;
  const index = Math.min(clip.frames.length - 1, Math.floor((ms % loopMs) / frameMs));
  return clip.frames[index];
}
