import axios from 'axios'
import { loadEnv } from 'vite'

const viteEnv = loadEnv('development', process.cwd(), 'VITE_')
const baseURL = process.env.VITE_API_BASE_URL?.trim() || viteEnv.VITE_API_BASE_URL?.trim()

if (!baseURL) {
  console.error('Set VITE_API_BASE_URL or configure it in .env.local before running this check.')
  process.exitCode = 1
} else {
  let healthURL
  try {
    healthURL = new URL(`${baseURL.replace(/\/+$/, '')}/health/ready`)
  } catch {
    console.error('VITE_API_BASE_URL must be an absolute URL for the API connection check.')
    process.exitCode = 1
  }

  if (healthURL) {
    try {
      const response = await axios.get(healthURL.href, {
        timeout: 5_000,
        headers: { Accept: 'application/json' },
      })

      if (response.data?.status !== 'ok') {
        throw new Error('The API health endpoint returned an unexpected response.')
      }

      console.log(`API connection successful: ${response.data.service}`)
    } catch (error) {
      const detail = axios.isAxiosError(error)
        ? error.response
          ? `HTTP ${error.response.status}`
          : error.message
        : error instanceof Error
          ? error.message
          : 'Unknown error'
      console.error(`API connection failed: ${detail}`)
      process.exitCode = 1
    }
  }
}
