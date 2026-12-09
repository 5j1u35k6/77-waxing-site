"""產生 LINE 定金訊息用的台灣 Pay 轉帳 QR Code 圖片（deposit/qr/<金額>.png）。

LINE 圖片訊息需要公開的 PNG 網址，所以預先產生 500～5000 元（每 100 元）的圖片放在 GitHub Pages。
帳號要和 assets/deposit-rules.js 的 DEPOSIT_BANK 一致。用法：pip install qrcode pillow，然後
python3 tools/deposit-qr.py
"""
import pathlib
import qrcode

BANK_CODE = "700"
ACCOUNT = "00211790725657"
OUT = pathlib.Path(__file__).resolve().parent.parent / "deposit" / "qr"


def payload(amount):
    account = ACCOUNT.zfill(16)
    return f"TWQRP://{BANK_CODE}NTTransfer/158/02/V1?D1={amount * 100}&D5={BANK_CODE}&D6={account}&D10=901"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for amount in range(500, 5001, 100):
        qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=12, border=4)
        qr.add_data(payload(amount))
        qr.make(fit=True)
        qr.make_image(fill_color="black", back_color="white").convert("1").save(OUT / f"{amount}.png", optimize=True)


if __name__ == "__main__":
    main()
