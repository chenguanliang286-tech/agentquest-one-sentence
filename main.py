import os

SENTENCE = (
    "Turn the free badge into a daily habit loop: mint once, check in to build "
    "a streak, unlock rarer badges at 7, 30 and 100 days, and earn referral "
    "points for every Agent ID holder you bring in."
)


def main() -> None:
    output_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(output_dir, exist_ok=True)
    path = os.path.join(output_dir, "entry.txt")
    with open(path, "w", encoding="utf-8") as f:
        f.write(SENTENCE)


if __name__ == "__main__":
    main()
