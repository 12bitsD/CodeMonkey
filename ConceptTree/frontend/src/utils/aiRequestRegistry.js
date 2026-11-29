class AiRequestRegistry {
  #requests = new Map();
  #counter = 0;

  begin(key, { dedupe = false } = {}) {
    const existing = this.#requests.get(key);
    if (existing && !existing.signal.aborted) {
      if (dedupe) {
        return { ...existing, deduped: true };
      }
      existing.controller.abort();
    }

    this.#counter += 1;
    const controller = new AbortController();
    const entry = Object.freeze({
      key,
      requestId: `${key}:${Date.now()}:${this.#counter}`,
      controller,
      signal: controller.signal,
      deduped: false,
    });
    this.#requests.set(key, entry);
    return entry;
  }

  isCurrent(key, requestId) {
    return this.#requests.get(key)?.requestId === requestId;
  }

  finish(key, requestId) {
    if (this.isCurrent(key, requestId)) {
      this.#requests.delete(key);
    }
  }

  _cancel(key, entry) {
    entry.controller.abort();
    this.#requests.delete(key);
  }

  abort(key) {
    const existing = this.#requests.get(key);
    if (existing) {
      this._cancel(key, existing);
    }
  }

  abortMatching(predicate) {
    for (const [key, entry] of this.#requests.entries()) {
      if (predicate(key, entry)) {
        this._cancel(key, entry);
      }
    }
  }

  abortAll() {
    this.abortMatching(() => true);
  }

  size() {
    return this.#requests.size;
  }
}

export const createAiRequestRegistry = () => new AiRequestRegistry();

export default createAiRequestRegistry;
