import type { CapacitorConfig } from '@capacitor/cli'

const isTest = process.env.APP_ENV === 'test'

const config: CapacitorConfig = {
  appId: isTest ? 'com.samtravels.driver.sandbox' : 'com.samtravels.driver',
  appName: isTest ? 'Sam Travels Driver TEST' : 'Sam Travels Driver',
  webDir: 'dist',
  bundledWebRuntime: false,
}

export default config
