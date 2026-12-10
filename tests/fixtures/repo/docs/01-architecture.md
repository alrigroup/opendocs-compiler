# Architecture

## Core Pipeline

The pipeline converts GitHub events into strict typed blocks.

```ts
export function pipeline(): void {
  // noop
}
```

## Failure Modes

The compiler fails closed when ownership metadata is missing.

| Failure | Exit code |
| --- | --- |
| Missing README | 3 |
| Invalid manifest | 4 |
