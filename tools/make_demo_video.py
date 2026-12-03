"""Build the synthetic product clip using the bundled geometric drawing."""
from pathlib import Path
import subprocess


def main() -> None:
    samples = Path(__file__).resolve().parents[1] / "creator" / "public" / "samples"
    subprocess.run([
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-loop", "1", "-framerate", "24", "-i", str(samples / "demo-1.png"),
        "-t", "4", "-vf", "scale=480:270", "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(samples / "demo-product.mp4"),
    ], check=True, timeout=30)


if __name__ == "__main__":
    main()
