// Error type providers throw; .code tells the resolver whether to retry, fail over or give up.
class SourceError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

module.exports = { SourceError };
