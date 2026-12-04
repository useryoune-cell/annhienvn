"""Train a research-only RGB calibration model from paired samples.

Usage: python -m scripts.train_spo2_research --database PATH --device MODEL --output PATH
"""

import argparse
import json
import sqlite3
from pathlib import Path

from backend.spo2_calibration import read_samples, train_research_model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', type=Path, required=True)
    parser.add_argument('--device', required=True, help='Exact phone model entered with paired samples')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if not args.database.is_file():
        parser.error('Không tìm thấy cơ sở dữ liệu mẫu đối chiếu.')
    with sqlite3.connect(f'file:{args.database.resolve()}?mode=ro', uri=True) as connection:
        try:
            samples = read_samples(connection)
        except sqlite3.OperationalError:
            parser.error('Cơ sở dữ liệu chưa có bảng mẫu SpO₂ nghiên cứu.')
    try:
        model = train_research_model(samples, args.device.strip())
    except (ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(model, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"Research model saved. Held-out RMSE: {model['validation']['rmse']} percentage points; not validated for medical use.")


if __name__ == '__main__':
    main()
