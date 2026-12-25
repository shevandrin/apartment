export async function requestTimeout<T>(request: Promise<T>, milliseconds = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Firebase connection timed out.')), milliseconds)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
