import { defineHandler, getRouterParam, HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { storageFailure } from "../../utils/drops"
import { openReviewImage } from "../../utils/github-review"

const notFound = () => new HTTPError({ status: 404, statusText: "Not found" })

export default defineHandler(async (event) => {
  const image = await openReviewImage(event, getRouterParam(event, "ticket")!)
  if (!image) throw notFound()
  let response: Response
  try {
    response = await blob.serve(event.req, image.blobKey!, { cacheControl: "public, max-age=86400" })
  } catch (error) {
    throw storageFailure(error)
  }
  if (response.status === 404) throw notFound()
  return response
})
