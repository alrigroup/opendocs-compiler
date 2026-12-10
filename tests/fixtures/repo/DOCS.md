# Example SDK Technical Manual

> **Summary:** The Example SDK provides a deterministic C11 IPC binding layer used by ARWE and ARWS units.

## Overview

The SDK is split into three layers: transport, framing and validation.

- Zero-copy `memfd` delivery
- Strict C11 compliance
- Constant-time hash verification

> [!WARNING] Stability
> The framing layer is still experimental and may change without notice.

## Architecture

| Component | Protocol | Port |
| --- | --- | --- |
| ARWS | IPC | 9500 |
| ARWE | memfd | 3016 |

The server registers with the gateway in [arwe_server.c](src/arwe_server.c#L10-L20).

```c title="register.c"
int arwe_register(void) {
    return ar_ipc_call(ARWE_OP_REGISTER, NULL, 0);
}
```

## API

GET /arapi/opendocs/index.json - Returns the consolidated documentation index.

![Architecture diagram](docs/assets/architecture.png)

### Deep Dive

The framing layer rejects unknown opcodes before dispatch.

GET the file from disk is not a valid endpoint line.
