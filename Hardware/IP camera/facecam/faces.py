"""Manage the enrolled gallery: list, remove, allow, deny."""

from __future__ import annotations

import argparse

import numpy as np

from .config import load_config
from .gallery import Gallery


def _consistency(entry) -> str:
    """Mean similarity between a person's own samples (higher = a tighter, more reliable set)."""

    vectors = entry.embeddings
    if len(vectors) < 2:
        return "-"
    values = [float(np.dot(vectors[i], vectors[j])) for i in range(len(vectors)) for j in range(i + 1, len(vectors))]
    return f"{sum(values) / len(values):.2f}"


def _advice(entry) -> str:
    if entry.samples < 8:
        return "few samples: re-enroll with 10"
    return ""


def _print_table(gallery: Gallery) -> None:
    entries = gallery.entries()
    if not entries:
        print("No faces enrolled. Use: python -m facecam.enroll --name <name> --allow")
        return
    width = max(len(entry.name) for entry in entries)
    print(f"{'NAME':<{width}}  {'GARAGE':<6}  SAMPLES  SELF-SIM  UPDATED")
    for entry in entries:
        print(
            f"{entry.name:<{width}}  "
            f"{'allow' if entry.allow else 'deny':<6}  "
            f"{entry.samples:>7}  {_consistency(entry):>8}  {entry.updated}  {_advice(entry)}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(prog="facecam.faces", description="Manage enrolled faces.")
    parser.add_argument("--config", help="Path to config.json")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list", help="Show enrolled people")

    remove = sub.add_parser("remove", help="Delete a person")
    remove.add_argument("name")
    remove.add_argument("--yes", action="store_true", help="Do not ask for confirmation")

    allow = sub.add_parser("allow", help="Allow this person to open the garage")
    allow.add_argument("name")

    deny = sub.add_parser("deny", help="Recognize this person but never open the garage")
    deny.add_argument("name")

    args = parser.parse_args()
    cfg = load_config(args.config)
    gallery = Gallery(cfg.gallery_path, model=cfg.recognition.model)
    if gallery.warning:
        print(f"WARNING: {gallery.warning}")

    if args.command == "list":
        _print_table(gallery)
        return 0

    if args.command == "remove":
        if not args.yes:
            answer = input(f"Remove {args.name!r}? [y/N] ").strip().lower()
            if answer not in {"y", "yes"}:
                print("cancelled")
                return 0
        if gallery.remove(args.name):
            print(f"removed {args.name!r}")
            _print_table(gallery)
            return 0
        print(f"not found: {args.name!r}")
        return 1

    if args.command in {"allow", "deny"}:
        allow_value = args.command == "allow"
        if gallery.set_allow(args.name, allow_value):
            print(f"{args.name!r}: garage {'ALLOWED' if allow_value else 'DENIED'}")
            _print_table(gallery)
            return 0
        print(f"not found: {args.name!r}")
        return 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
