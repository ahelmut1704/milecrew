import type { ExpoConfig } from 'expo/config';

// Brand values come from env so the product can be renamed without code changes.
const name = process.env.EXPO_PUBLIC_BRAND_NAME ?? 'MILECREW';
const scheme = process.env.EXPO_PUBLIC_APP_SCHEME ?? 'milecrew';
const webHost = (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://milecrew.example').replace(/^https?:\/\//, '');

const config: ExpoConfig = {
  name,
  slug: 'milecrew',
  scheme,
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'example.milecrew.app',
    supportsTablet: false,
    associatedDomains: [`applinks:${webHost}`],
    infoPlist: {
      NSLocationWhenInUseUsageDescription: 'We use your location only while you record a run, to measure distance. Your route is never shown to your crew.',
      NSLocationAlwaysAndWhenInUseUsageDescription: 'Allow location while the screen is locked so a run you started keeps recording. Recording stops when you finish.',
    },
  },
  android: {
    package: 'example.milecrew.app',
    intentFilters: [{ action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: webHost, pathPrefix: '/c/' }, { scheme: 'https', host: webHost, pathPrefix: '/i/' }], category: ['BROWSABLE', 'DEFAULT'] }],
  },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    [
      'expo-location',
      {
        // A run that the runner started keeps recording with the screen locked (foreground service on Android,
        // background location mode on iOS). We never track outside an active recording.
        locationWhenInUsePermission: 'We use your location only while you record a run, to measure distance. Your route is never shown to your crew.',
        isIosBackgroundLocationEnabled: true,
        // No ACCESS_BACKGROUND_LOCATION: a user-started run uses a location foreground service instead.
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
  ],
  experiments: { typedRoutes: false },
};
export default config;
