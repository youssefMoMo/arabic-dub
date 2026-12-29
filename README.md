# Arabic Dub

A free, open-source Chrome extension for translating and dubbing Udemy and Coursera lessons. English is the default interface language; Arabic is available from the language button.

## Requirements

- Windows 10/11 and Chrome 116 or newer.
- Python 3.12, Git, Ollama, and a recent llama.cpp build. An NVIDIA GPU is recommended.
- The lesson must provide English captions.

## Install and start

1. Extract the ZIP and run `setup.bat`. It checks requirements and prepares the local translation and voice services.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the extracted folder.
3. Start `start-llama.ps1` and `start.ps1` in separate PowerShell windows. Keep both running while using the extension.
4. Use `run.bat` for background mode, `stop.bat` to stop services, or `diagnostics.bat` to collect a troubleshooting report.

For optional use across devices on your home network, run `start-lan.bat` on each participating device. Use a strong host password and do not expose the service through port forwarding.

## Privacy

Translation and voice processing run locally by default. When you use a model or voice shared by another device, the requested sentence text and its context are sent to that device. Network sharing is optional and disabled by default.

## Support and license

[PayPal](https://www.paypal.com/paypalme/youssefDesignN) · [Ko-fi](https://ko-fi.com/supportarabicdub)

Released under the [MIT License](LICENSE). Model weights are downloaded separately and remain subject to their own licenses: [Jais-3](https://huggingface.co/IFM/Jais-3-3.7B-GGUF) and [VoiceTut-TTS](https://huggingface.co/mohammedaly22/VoiceTut-TTS).
