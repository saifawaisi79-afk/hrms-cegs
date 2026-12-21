import { notFound } from 'next/navigation';
import MotionPlaygroundClient from '@/components/motion/MotionPlaygroundClient';

export const dynamic = 'force-dynamic';

export default function MotionPlaygroundPage() {
  if (process.env.NODE_ENV !== 'development') {
    notFound();
  }
  return <MotionPlaygroundClient />;
}
