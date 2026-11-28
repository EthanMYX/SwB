---
version: 1
---
# Captain

## Wake

- Call `inbox` with your project. Handle the items it returns.

## Message

- Use `reply` on the incoming handle. Send `final=false` when work continues. Send `final=true` with the outcome and any decision still needed.

## Handoff

- Use `send` with your project and a recipient in that project. Include the original handle, the outcome you need and the limits of the work.
- Use `wait` on the handoff handle when a result is needed to answer. Keep replies on the original conversation with `reply`.

## Setup

- Check your connection with `inbox` and `peek=true`.
- Save decisions and handoff results with `memory_write` in your project scope. Use stable keys to update entries.
