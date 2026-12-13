"""Measure image-space changes in the supplied 6th 8本目 cockpit recording.

Run with Python, numpy, Pillow and ffmpeg. Supply the original MP4 as the
first argument and optionally a path for a contact sheet as the second.
No video frames are kept unless the caller requests the sheet.
"""
import argparse
import io
import subprocess

import numpy as np
from PIL import Image, ImageDraw

REFERENCE = 68.44  # onset of sustained rolling noise, not a visible wheel contact
TIMES = (0, 1, 2, 5)
# Horizontal sampling windows on the grass/pavement boundaries at 800 x 450.
WINDOWS = ((70, 565), (100, 535), (55, 595), (125, 610), (55, 530))


def frame(movie, seconds, paired=False):
    # The archived comparison has an 84 px title strip and two 720×406
    # panels. Only the left one is the supplied cockpit recording.
    filters = "crop=720:406:0:84," if paired else ""

    raw = subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-ss", str(seconds), "-i", movie,
        "-an", "-vf", filters + "scale=800:450", "-frames:v", "1", "-vcodec", "png",
        "-f", "image2pipe", "-",
    ])
    return Image.open(io.BytesIO(raw)).convert("RGB")


def edge(mask, start):
    points = []
    for x in range(start, start + 130):
        for y in range(252, 150, -1):
            if mask[y-2:y+1, x].all() and not mask[y+2:y+6, x].any():
                points.append((x, y))
                break
    points = np.array(points)
    for _ in range(3):
        slope, intercept = np.polyfit(*points.T, 1)
        points = points[abs(points[:, 1] - slope*points[:, 0] - intercept) < 3]
    return slope, points


def ridge_alignment(reference, current):
    # Translation and change of slope of the distant ridge. A trimmed fit
    # rejects the propeller and canopy ribs where they obscure the skyline.
    best = None
    for dx in range(-115, 46):
        xs = np.arange(37, 315)
        xi = xs + dx
        valid = (xi > 30) & (xi < 325) & np.isfinite(reference[xs]) & np.isfinite(current[xi])
        x = xs[valid] - 180
        dy = current[xi[valid]] - reference[xs[valid]]
        if len(x) < 100:
            continue
        keep = np.ones(len(x), dtype=bool)
        for _ in range(3):
            tilt, shift = np.polyfit(x[keep], dy[keep], 1)
            residual = abs(dy - tilt*x - shift)
            keep = residual <= max(2, np.percentile(residual, 72))
        result = (np.median(residual), dx, tilt, shift)
        if best is None or result[0] < best[0]:
            best = result
    if best is None:
        raise ValueError("Distant ridge could not be matched")
    return best[1:]


def measure(img, reference, *, heading_only=False):
    red, green, blue = np.asarray(img, dtype=float).transpose(2, 0, 1)
    grass = (green-blue > 15) & (red-blue > 10) & (green > red*.89)
    ridge = skyline(red, blue)
    dx, tilt = (0, 0) if reference is None else ridge_alignment(reference, ridge)[:2]
    # Position of the centre mast in the same rows in every frame.
    _, mast_x = np.nonzero(red[120:145, 370:435] < 55)
    if mast_x.size == 0:
        raise ValueError("Centre mast not found")
    mast = 370 + np.median(mast_x)
    if heading_only:
        return ridge, dx, mast, None
    fractions = []
    draw = ImageDraw.Draw(img)
    for index, (left, right) in enumerate(WINDOWS):
        slopes = []
        for start in (left, right):
            slope, points = edge(grass, start)
            slopes.append((slope - tilt) / (1 + slope * tilt))
            if index == 0:
                for x, y in points:
                    draw.line((x, y-1, x, y+1), fill="#ff5155")
        fractions.append(slopes[1] / (slopes[1] - slopes[0]))
    draw.line((mast, 120, mast, 144), fill="#37dcff", width=2)
    return ridge, dx, mast, np.array(fractions)


def skyline(red, blue):
    ridge = np.full(800, np.nan)
    mountains = (blue[104:205, 30:325] < 170) & (red[104:205, 30:325] < 115)
    ridge[30:325] = np.where(mountains.any(axis=0), 104 + mountains.argmax(axis=0), np.nan)
    return ridge


def main(movie, sheet=None):
    reference = None
    canvas = Image.new("RGB", (1200, 460), "#17232b")
    for i, seconds in enumerate(TIMES):
        img = frame(movie, REFERENCE + seconds)
        ridge, dx, mast, fractions = measure(img, reference)
        if reference is None:
            reference, initial_mast, initial_fractions = ridge, mast, fractions
        delta = fractions - initial_fractions
        bearing_px = mast - initial_mast - dx  # positive is a rightward turn
        print(f"t={seconds:+d} s  edge_index=[{delta.min():+.3f}, {delta.max():+.3f}]"
              f"  mast_minus_ridge={bearing_px:+.1f} px")
        x, y = i % 2 * 600, i // 2 * 230
        canvas.paste(img.crop((0, 88, 800, 358)).resize((600, 202)), (x, y+26))
        ImageDraw.Draw(canvas).text((x+12, y+5), f"{REFERENCE+seconds:.2f} s   T{seconds:+d} s", fill="white")
    if sheet:
        canvas.save(sheet)


def heading_trace(movie, paired, approach):
    """Signed image displacement, not yaw angles. Probe neighbouring frames
    to bracket camera shake, a moving propeller and frame rounding."""
    origin = 2.0 if paired else REFERENCE
    reference, _, start, _ = measure(frame(movie, origin, paired), None, heading_only=True)
    print("seconds,low_px,median_px,high_px")
    # Leave two neighbouring frames before the first sample in a 2 s lead-in.
    for step in range(-7 if approach else 0, 21):
        seconds = step / 4
        samples = []
        for offset in (-2, -1, 0, 1, 2):
            img = frame(movie, origin + seconds + offset / 30, paired)
            _, dx, mast, _ = measure(img, reference, heading_only=True)
            samples.append(mast - start - dx)
        print(f"{seconds:.2f},{min(samples):.1f},{np.median(samples):.1f},{max(samples):.1f}")


FPS = 30


def mast_line(red):
    # Fit the dark strip of the mast above the fairing. Ignore rows
    # where an arch, propeller or distant trees merge with the mast.
    y = np.arange(75, 161)
    dark = red[y, 370:435] < 55
    valid = (dark.sum(axis=1) >= 9) & (dark.sum(axis=1) <= 16)
    if valid.sum() < 20:
        raise ValueError("Insufficient visible mast")
    y = y[valid]
    x = 370 + dark[valid] @ np.arange(65) / dark[valid].sum(axis=1)
    for _ in range(2):
        line = np.polyfit(y, x, 1)
        keep = abs(x - np.polyval(line, y)) < 2
        x, y = x[keep], y[keep]
    return line


def brace_line(red, blue, start, end):
    rows = np.arange(15, 130)
    r = red[rows, start:end].astype(float)
    brown = (r < 145) & (r - blue[rows, start:end] > 12)
    widths = brown.sum(axis=1)
    valid = (widths >= 5) & (widths <= 24)
    y = rows[valid]
    x = start + brown[valid] @ np.arange(end-start) / widths[valid]
    for _ in range(3):
        if len(y) < 38:
            return [np.nan, np.nan]
        line = np.polyfit(y, x, 1)
        keep = abs(x - np.polyval(line, y)) < 2
        x, y = x[keep], y[keep]
    return line


def brace_offset(left, right, mast, width):
    # x = a*y + b. Rotate into the mast frame and express x as
    # transverse distance at each height along the mast.
    a, b = mast

    def relative(line):
        m, c = line
        return np.array([(m-a)/(1+a*m), (c-b)*np.hypot(1,a)/(1+a*m)])

    l, r = relative(left), relative(right)
    slope, start = r-l
    if not np.isfinite(slope) or slope >= 0:
        return np.nan
    y = (width-start)/slope
    return np.polyval((l+r)/2, y)


def cockpit_frames(movie, paired):
    origin = 2.0 if paired else REFERENCE
    crop = "crop=720:406:0:84," if paired else ""
    args = ["ffmpeg", "-loglevel", "error", "-ss", str(origin - 2), "-i", movie,
            "-an", "-vf", crop + f"scale=800:450,fps={FPS}", "-frames:v", str(8 * FPS),
            "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    with subprocess.Popen(args, stdout=subprocess.PIPE) as proc:
        for _ in range(8 * FPS):
            buf = proc.stdout.read(450 * 800 * 3)
            if len(buf) != 450 * 800 * 3:
                raise ValueError("Incomplete cockpit footage")
            yield np.frombuffer(buf, np.uint8).reshape(450, 800, 3).transpose(2, 0, 1)
    if proc.returncode:
        raise subprocess.CalledProcessError(proc.returncode, args)


def landmarks(movie, paired, braces=False):
    features = []
    for red, _, blue in cockpit_frames(movie, paired):
        mast = mast_line(red)
        offsets = ()
        if braces:
            left = brace_line(red, blue, 210, 369)
            right = brace_line(red, blue, 450, 640)
            # Avoid comparing different parts of the V as the head tilts.
            offsets = tuple(brace_offset(left, right, mast, w) for w in (180, 210, 240))
        features.append((skyline(red, blue), mast, *offsets))
    return features


def shoulder_line(edge_y, start, end):
    # Median of slopes of widely separated pairs. Ignore isolated gaps
    # where crew and canopy obscure the boundary.
    x = np.arange(start, end)
    x = x[np.isfinite(edge_y[x])]
    if len(x) < 60:
        return np.nan, np.nan
    i, j = np.triu_indices(len(x), 1)
    wide = x[j] - x[i] > .4 * (end - start)
    if not wide.any():
        return np.nan, np.nan
    a, b = x[i[wide]], x[j[wide]]
    slope = np.median((edge_y[b] - edge_y[a]) / (b - a))
    return slope, np.median(edge_y[x] - slope*x)


SHOULDER_CUTS = (0, 15, 30, 45, 60)


def shoulder_series(red, green, blue):
    # Dry grass on the left verge can have more red than green. Look
    # for a sustained loss of yellow-green colour going down the frame.
    top, bottom = 148, 258
    r, g, b = (c[top:bottom].astype(float) for c in (red, green, blue))
    grass = (g-b > 22) & (r-b > 15) & (g > r*.72)
    # Use the last grass pixel in the lowest qualifying 8-row window.
    rows = np.lib.stride_tricks.sliding_window_view(grass, 8, axis=0)
    edge = rows[:, :, :3].all(axis=2) & ~rows[:, :, 4:].any(axis=2)
    y = np.where(edge.any(axis=0), top + 2 + len(edge) - 1 - edge[::-1].argmax(axis=0), np.nan)
    mast = mast_line(red)
    for cut in SHOULDER_CUTS:
        left, l0 = shoulder_line(y, 30+cut, 260+cut//3)
        right, r0 = shoulder_line(y, 540-cut//3, 770-cut)
        if not left < 0 < right:
            yield np.nan
            continue
        x = (l0-r0) / (right-left)
        yield np.polyval(mast, right*x+r0) - x


def shoulder_report(movie, paired):
    values = np.array([list(shoulder_series(*rgb)) for rgb in cockpit_frames(movie, paired)])
    # A gap invalidates its full five-frame window. Do not interpolate
    # through missing edges or choose a window based on the desired yaw.
    medians = np.median(np.lib.stride_tricks.sliding_window_view(values, 5, axis=0), axis=2)
    print("seconds," + ",".join(f"cut{cut}_px" for cut in SHOULDER_CUTS))
    for i, row in enumerate(medians):
        print(f"{(i+2-2*FPS)/FPS:.5f}" + "".join(f",{v:.4f}" for v in row))


def heading_series(features):
    reference, mast, *origin = features[2 * FPS]
    # Compare at the mean ridge height, following its vertical shift
    # and tilt to the mast. For small image rotations, the common
    # horizontal displacement cancels when both are at the same height.
    y = np.nanmedian(reference)
    x = np.polyval(mast, y)
    values = []
    for ridge, line, *offsets in features:
        dx, tilt, shift = ridge_alignment(reference, ridge)
        level = y + shift + tilt * (x - 180)
        fixed = np.polyval(line - mast, 132) - dx
        corrected = np.polyval(line, level) - x - dx
        values.append((fixed, corrected, tilt, *np.subtract(offsets, origin)))
    return np.array(values)


def dense_report(values, timing):
    if not timing:
        print("seconds,fixed_px,corrected_px,tilt" + (",brace180_px,brace210_px,brace240_px" if values.shape[1] > 3 else ""))
        for i, (fixed, corrected, tilt, *offsets) in enumerate(values):
            print(f"{(i-2*FPS)/FPS:.5f},{fixed:.4f},{corrected:.4f},{tilt:.5f}" + "".join(f",{x:.4f}" for x in offsets))
        return
    print("method,origin_frames,minimum_s,minimum_px,return_before_s,return_by_s")
    for col, label in enumerate(("fixed", "corrected")):
        median = np.median(np.lib.stride_tricks.sliding_window_view(values[:, col], 5), axis=1)
        for shift in range(-3, 4):
            # Re-anchor displacement as well as time for every hypothesized contact.
            start = 2 * FPS + shift - 2
            change = median[start:start + 5 * FPS + 1] - median[start]
            low = change.argmin()
            crossing = np.flatnonzero(change[low:] >= 0)
            bounds = ","
            if change[low] < 0 and crossing.size:
                i = low + crossing[0]
                bounds = f"{(i-1)/FPS:.4f},{i/FPS:.4f}"
            print(f"{label},{shift},{low/FPS:.4f},{change[low]:.3f},{bounds}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("movie")
    parser.add_argument("sheet", nargs="?")
    parser.add_argument("--heading", action="store_true", help="sample the first five seconds at 4 Hz")
    parser.add_argument("--approach", action="store_true", help="include the final 1.75 s before the reference")
    parser.add_argument("--paired", action="store_true", help="use the archived cockpit-match.mp4")
    parser.add_argument("--dense", action="store_true", help="measure mast and ridge at 30 Hz")
    parser.add_argument("--timing", action="store_true", help="vary the rolling-noise origin by up to three frames")
    parser.add_argument("--braces", action="store_true", help="include cockpit motion relative to the mast in the dense series")
    parser.add_argument("--shoulders", action="store_true", help="track the mast relative to the runway vanishing point")
    args = parser.parse_args()
    if args.braces and args.timing:
        parser.error("--braces requires individual frames")
    if args.shoulders:
        if args.dense or args.timing or args.braces or args.heading or args.approach or args.sheet:
            parser.error("--shoulders is a separate measurement")
        shoulder_report(args.movie, args.paired)
    elif args.dense or args.timing or args.braces:
        dense_report(heading_series(landmarks(args.movie, args.paired, args.braces)), args.timing)
    elif args.paired or args.heading or args.approach:
        if args.sheet:
            parser.error("a contact sheet requires the original movie without --heading")
        heading_trace(args.movie, args.paired, args.approach)
    else:
        main(args.movie, args.sheet)
