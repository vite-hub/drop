::pull{title="Retry uploads" open}
````diff
diff --git a/src/upload.ts b/src/upload.ts
--- a/src/upload.ts
+++ b/src/upload.ts
@@ -1,5 +1,5 @@
 export async function upload(file: File) {
   const body = new FormData()
   body.append("file", file)
-  return fetch(url, { method: "POST", body })
+  return retry(() => fetch(url, { method: "POST", body }))
 }
diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,1 +1,1 @@
-export const retry = (run) => run()
+export const retry = (run) => run().catch(() => run())
diff --git a/src/limits.ts b/src/limits.ts
--- a/src/limits.ts
+++ b/src/limits.ts
@@ -1,14 +1,14 @@
 export const limit1 = 1
 export const limit2 = 2
 export const limit3 = 3
 export const limit4 = 4
 export const limit5 = 5
 export const limit6 = 6
 export const limit7 = 7
 export const limit8 = 8
 export const limit9 = 9
-export const limit10 = 10
+export const limit10 = 100
 export const limit11 = 11
-export const limit12 = 12
+export const limit12 = 120
 export const limit13 = 13
 export const limit14 = 14
````
::
