import type { Generator } from "../types.ts"

// Generator chain: tries generators in order. Falls back only when nothing
// has been written to the stream yet (a mid-stream failure cannot be cleanly
// restarted), ending on the local extractive generator which never throws.
export function chainGenerator(generators: Generator[]): Generator {
  let lastUsed = generators[generators.length - 1]?.name ?? "none"
  return {
    get name() {
      return `generate-chain (${lastUsed})`
    },
    async streamAnswer(query, cited, write, opts) {
      for (const g of generators) {
        let wrote = false
        try {
          const answer = await g.streamAnswer(query, cited, async (d) => {
            wrote = true
            await write(d)
          }, opts)
          lastUsed = g.name
          return answer
        } catch (e) {
          if (wrote) throw e // partial answer already streamed; cannot restart
        }
      }
      throw new Error("generate: no generator available")
    },
  }
}
