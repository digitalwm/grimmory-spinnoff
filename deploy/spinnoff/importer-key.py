"""Generate a root-only key and send the verifier and enrollment SQL to a MariaDB pipe."""
import argparse
import hashlib
import os
from pathlib import Path
import secrets
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=int, required=True)
    parser.add_argument("--file", type=Path, required=True)
    args = parser.parse_args()
    if args.library <= 0 or sys.stdout.isatty() or os.geteuid() != 0:
        parser.error("Use a positive library ID, run as root and pipe the output to MariaDB")
    sql = Path(__file__).with_name("create-importer.sql").read_text()
    os.umask(0o077)
    key = secrets.token_hex(32)
    with args.file.open("x", encoding="ascii") as output:
        output.write(key + "\n")
    verifier = hashlib.sha256(key.encode("ascii")).hexdigest()
    print(f"SET @key_digest='{verifier}', @library_id={args.library};")
    print(sql)


if __name__ == "__main__":
    main()
