declare module "#drop/server-app-runtime" {
  /**
   * The folder of the files that a server app's origin serves under `/__drop/`, when they are read from disk, or null
   * on a host where server apps don't run.
   */
  export const runtimeDir: (() => string) | null
}
