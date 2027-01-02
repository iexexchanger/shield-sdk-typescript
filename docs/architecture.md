# Client architecture

One connected client holds the HTTPS origin, private route, environment, credential, optional project domain and language. Supply the domain only when required by the connection. The transport validates the response version, structure and correlation with the original request.

`Shield.local()` works offline. Use a separate site secret for pseudonymous email features. Store this secret independently of the API key. Never use an API credential as the derivation secret.

The server validates each block, loads project history and produces an immutable receipt. Your application controls its own thresholds and any follow-up work. The SDK has no action modes or continuation tokens.
