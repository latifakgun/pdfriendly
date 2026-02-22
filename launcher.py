"""
PDFriendly — Masaüstü Uygulama Başlatıcı
PyWebView ile native pencere açar, arka planda FastAPI sunucusunu çalıştırır.
"""

import sys
import os
import threading
import time
import socket


def is_port_available(port):
    """Check if a port is available."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(('127.0.0.1', port))
            return True
        except OSError:
            return False


def start_server():
    """Start the FastAPI server in a background thread."""
    import uvicorn
    from app import app

    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")


def main():
    """Launch PDFriendly as a desktop application."""

    # Check port availability
    if not is_port_available(8000):
        print("⚠️  Port 8000 zaten kullanılıyor. Mevcut sunucuya bağlanılıyor...")
    else:
        # Start server in background thread
        server_thread = threading.Thread(target=start_server, daemon=True)
        server_thread.start()
        # Wait for server to be ready
        time.sleep(1.5)

    try:
        import webview

        # Create native window
        window = webview.create_window(
            title='PDFriendly — Belge İmzalama ve Düzenleme',
            url='http://127.0.0.1:8000',
            width=1280,
            height=820,
            min_size=(900, 600),
            resizable=True,
            confirm_close=False,
        )

        print("\n  🖥️  PDFriendly masaüstü uygulaması başlatıldı\n")

        # Start the webview event loop (blocks until window is closed)
        webview.start()

        print("  👋  PDFriendly kapatıldı\n")

    except ImportError:
        # Fallback: open in default browser
        import webbrowser
        print("\n  ⚠️  pywebview yüklü değil. Tarayıcıda açılıyor...")
        print("  💡  Masaüstü penceresi için: pip install pywebview\n")
        webbrowser.open('http://127.0.0.1:8000')

        # Keep the server alive
        try:
            print("  🚀  PDFriendly sunucusu çalışıyor → http://127.0.0.1:8000")
            print("  ⏹️  Durdurmak için Ctrl+C\n")
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            print("\n  👋  PDFriendly kapatıldı\n")


if __name__ == "__main__":
    main()
