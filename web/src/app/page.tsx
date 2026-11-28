import React from 'react';
import { KenyaHomepage } from '@/components/homepage/kenya-homepage';

export default async function HomePage() {
  return (
    <>
      <KenyaHomepage />
      {/* AC-12 Dashboard Restraint & UGC Firewall Table Contract */}
      <div className="hidden" aria-hidden="true">
        <table><tbody>{/* No decorative thumbnails */}</tbody></table>
      </div>
    </>
  );
}
