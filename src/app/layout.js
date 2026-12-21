import { Inter } from 'next/font/google';
import './globals.css';
import '@/styles/motion.css';
import { MotionRoot } from '@/components/motion';

const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'CEGS HRMS',
  description: 'Enterprise-grade HRMS for Career Experts Global Solutions (CEGS). Manage employees, payroll, attendance, leaves, assets, and more.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={inter.className}>
        <MotionRoot>{children}</MotionRoot>
      </body>
    </html>
  );
}
