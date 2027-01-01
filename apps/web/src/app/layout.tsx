import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { PRODUCT } from '../name';
import '../components/arc/foundation.css';
import '../styles/app.css';
import '../styles/page.css';
import '../styles/widgets.css';
import '../styles/open.css';
import '../styles/more.css';
import '../styles/parts.css';
import '../styles/dock.css';
import '../styles/tasks.css';
import '../styles/setup.css';
import '../styles/base.css';
import '../styles/updates.css';
import '../styles/access.css';
import '../styles/settings.css';
import '../styles/custom.css';
import '../styles/ask.css';
import '../styles/apps.css';
import '../styles/machines.css';
import '../styles/house.css';
import '../styles/connect.css';
import '../styles/site.css';

export const metadata: Metadata = {
  title: PRODUCT,
  robots: { index: false },
  manifest: 'manifest.webmanifest',
  icons: {
    icon: [
      { url: 'favicon.ico', sizes: '48x48' },
      { url: 'icon.svg', type: 'image/svg+xml' },
    ],
    apple: 'icon-apple.png',
  },
  appleWebApp: { title: PRODUCT, statusBarStyle: 'black' },
};
export const viewport: Viewport = { themeColor: '#0a0a0a', width: 'device-width', initialScale: 1 };

const empty = { __html: 'null' };
const files = { __html: "TURBOPACK_CHUNK_BASE_PATH='/_next/'" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script suppressHydrationWarning dangerouslySetInnerHTML={files} />
      </head>
      <body>
        <script id="boot" type="application/json" suppressHydrationWarning dangerouslySetInnerHTML={empty} />
        {children}
      </body>
    </html>
  );
}
