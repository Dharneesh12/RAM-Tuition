import React from 'react';
import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Empty } from '../ui/kit.jsx';

export default function NotFound() {
  return (
    <div className="card">
      <Empty icon={Compass} title="Page not found" action={<Link className="btn primary" to="/">Go to dashboard</Link>}>
        This page doesn’t exist or you don’t have access to it.
      </Empty>
    </div>
  );
}
