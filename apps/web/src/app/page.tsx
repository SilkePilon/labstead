'use client';

import dynamic from 'next/dynamic';

const Site = dynamic(() => import('./Site'), { ssr: false });
export default function Page() {
  return <Site />;
}
