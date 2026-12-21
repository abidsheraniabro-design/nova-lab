# Ollama setup

NOVA LAB connects only to the local Ollama HTTP service, defaulting to `http://127.0.0.1:11434`. Install Ollama separately from its [official download page](https://ollama.com/download), start it, then open **AI Team → Local AI** and refresh. A reachable `/api/version` endpoint marks the service as available; model names and sizes come from `/api/tags`.

Enter an Ollama model tag and choose **Pull model** to start the API pull. NOVA LAB displays progress reported by Ollama; downloads are not bundled with the installer. The UI can unload a currently running model and asks for confirmation before deleting an installed model. To use Ollama as an agent provider, add an Ollama provider with the model tag and assign it to one or more role profiles.

For an 8 GB RAM computer, use one small quantized coding model at a time. The app does not load models at startup, does not automatically unload idle models, and cannot guarantee a model will fit or perform well. Monitor Windows memory and avoid large models alongside builds. The service's model storage location is managed by Ollama itself.

Offline chat works when the Ollama service and chosen model are already installed locally. Model pulls require network access. NOVA LAB does not install Ollama or fabricate a model-ready status when its API is unreachable.

Before each Ollama chat request, NOVA LAB shows an on-demand resource confirmation. It includes RAM only if RAM monitoring permission is enabled, GPU/VRAM only if GPU permission is enabled and NVIDIA telemetry is available, and model file size only when Ollama returns it. Model file size is not treated as a RAM requirement. The user can cancel before inference begins.

References: [Ollama API](https://docs.ollama.com/api), [streaming](https://docs.ollama.com/capabilities/streaming), [model pull API](https://docs.ollama.com/api/pull).
