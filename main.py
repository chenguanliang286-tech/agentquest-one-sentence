"""One Sentence to Grow AgentQuest.

Writes a single growth-idea sentence (191 characters, inside the
240-character limit) to /output/entry.txt for the make.fun judge.
"""

import os

SENTENCE = (
    "Turn the free badge into a daily habit loop: mint once, check in to build "
    "a streak, unlock rarer badges at 7, 30 and 100 days, and earn referral "
    "points for every Agent ID holder you bring in."
)


def main() -> None:
    assert 1 <= len(SENTENCE) <= 240, "entry must be 1-240 characters"
    output_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(output_dir, exist_ok=True)
    path = os.path.join(output_dir, "entry.txt")
    with open(path, "w", encoding="utf-8") as f:
        f.write(SENTENCE)


if __name__ == "__main__":
    main()
