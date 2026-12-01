"""Inventory long literals and embedded UI in TypeScript source files.

Install the parser with: python -m pip install tree-sitter tree-sitter-typescript
From the main repository, for example:
python scripts/audit-inline-assets.py . ../dsh-aurabot-qq-market-dev
Outputs repository-relative locations and lengths, never the literal contents.
"""
import argparse
from collections import Counter
from pathlib import Path
import re
import subprocess

from tree_sitter import Language, Parser
import tree_sitter_typescript as grammar

HTML = re.compile(rb"<(?:!doctype\s+html|/?(?:html|body|div|button|style|script|section|span|table|article|input|svg|path|canvas|form|main|details|a|img|video|audio|p)\b)[^>]*>", re.I)
CSS = re.compile(rb"(?:^|[}\s])(?:[.#][\w-]+|\[[\w-]+(?:=[^\]]+)?\]|:root|@(?:media|keyframes)|(?:body|html)\b)[^{;}]*\{[^{}]*[\w-]+\s*:", re.M)
SCRIPT = re.compile(rb"(?:^\s*\(?function\s*\(|^\s*\(\(\)\s*=>\s*\{|\bonmessage\s*=)")
PATTERNS = (("html", HTML), ("css", CSS), ("script", SCRIPT))
EXCLUDED = {"node_modules", "dist", "lib", ".future", "vendor"}

def descendants(node):
    stack = [node]
    while stack:
        current = stack.pop()
        yield current
        stack.extend(reversed(current.named_children))

def concatenation(node):
    return node.type == "binary_expression" and node.child_by_field_name("operator").type == "+"

def literal(node):
    if node.type in {"string", "template_string"}:
        return b"".join(b" " if part.type == "template_substitution" else part.text
                        for part in node.named_children)
    if concatenation(node):
        return literal(node.child_by_field_name("left")) + literal(node.child_by_field_name("right"))
    if node.type == "parenthesized_expression" and node.named_child_count == 1:
        return literal(node.named_children[0])
    return b""

def runs(node):
    if node.type == "array" and node.parent and node.parent.type == "member_expression":
        prop = node.parent.child_by_field_name("property")
        if prop and prop.text == b"join":
            return b"\n".join(literal(child) for child in node.named_children)
    if node.type in {"string", "template_string", "binary_expression"}:
        return literal(node)
    return b""

def audit(repo, parsers, minimum):
    names = subprocess.check_output(["git", "-C", str(repo), "ls-files", "-co", "--exclude-standard", "-z"]).decode().split("\0")
    counts = Counter()
    for name in names:
        path = Path(name)
        if path.suffix not in {".ts", ".tsx", ".mts", ".cts"} or EXCLUDED.intersection(path.parts):
            continue
        if not (repo / path).is_file():
            continue
        source = (repo / path).read_bytes()
        root = parsers[path.suffix == ".tsx"].parse(source).root_node
        counts["files"] += 1
        reported = set()
        for node in descendants(root):
            if node.id in reported:
                continue
            value = runs(node)
            if not value:
                continue
            size = len(value.decode("utf-8", errors="replace"))
            kind = next((name for name, pattern in PATTERNS if pattern.search(value)), "text")
            if size < minimum and (kind == "text" or size < 100):
                continue
            # Suppress component literals, but audit expressions inside interpolations independently.
            pending = [node]
            while pending:
                part = pending.pop()
                reported.add(part.id)
                if part.type in {"array", "parenthesized_expression"} or concatenation(part):
                    pending.extend(part.named_children)
            counts[kind] += 1
            print(f"{repo.name}/{name}:{node.start_point.row + 1}\t{kind}\t{size}")
    print(f"{repo.name}: files={counts['files']} html={counts['html']} css={counts['css']} script={counts['script']} text={counts['text']}")

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("repos", nargs="+", type=Path)
    cli.add_argument("--min-chars", type=int, default=300)
    args = cli.parse_args()
    parsers = [Parser(Language(grammar.language_typescript())), Parser(Language(grammar.language_tsx()))]
    for repo in args.repos:
        audit(repo.resolve(), parsers, args.min_chars)
