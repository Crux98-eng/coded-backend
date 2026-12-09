import React from 'react';
import { Section, Text, Button } from '@react-email/components';
import Layout from './layout.js';

/**
 * Email template for ambassadors whose application has been approved.
 * @param {{name?: string, ambassadorId?: string, referralCode?: string, referralUrl?: string}} props
 */
export default function AmbassadorApprovedEmail({
  name = 'there',
  ambassadorId = '',
  referralCode = '',
  referralUrl = '',
}) {
  const appUrl = process.env.APP_URL || 'https://www.codedmastery.com';

  return React.createElement(Layout, null,
    React.createElement(Section, { style: { textAlign: 'center', padding: '0 0 24px' } },
      React.createElement(Text, { style: { margin: 0, fontSize: '18px', color: '#10b981', fontWeight: 700 } }, '✅ Account approved'),
      React.createElement(Text, { style: { margin: '16px 0 0', fontSize: '28px', fontWeight: 700, color: '#0f172a' } }, `Welcome aboard, ${name}!`),
      React.createElement(Text, { style: { margin: '16px 0 0', fontSize: '16px', color: '#475569' } }, 'Your ambassador account has been approved. You can now start sharing your referral link and earning commissions.')
    ),
    (ambassadorId || referralCode || referralUrl)
      ? React.createElement(Section, { style: { backgroundColor: '#f8fafc', borderRadius: '18px', padding: '24px', margin: '0 0 24px' } },
          React.createElement(Text, { style: { margin: 0, fontSize: '14px', color: '#0f172a', fontWeight: 700 } }, 'Your ambassador details'),
          ambassadorId ? React.createElement(Text, { style: { margin: '12px 0 0', fontSize: '15px', color: '#475569' } }, React.createElement('strong', null, 'Ambassador ID:'), ' ', ambassadorId) : null,
          referralCode ? React.createElement(Text, { style: { margin: '8px 0 0', fontSize: '15px', color: '#475569' } }, React.createElement('strong', null, 'Referral code:'), ' ', referralCode) : null,
          referralUrl ? React.createElement(Text, { style: { margin: '8px 0 0', fontSize: '15px', color: '#475569', wordBreak: 'break-all' } },
            React.createElement('strong', null, 'Referral link:'), ' ',
            React.createElement('a', { href: referralUrl, style: { color: '#2563eb', textDecoration: 'none' } }, referralUrl)
          ) : null
        )
      : null,
    React.createElement(Section, { style: { textAlign: 'center' } },
      React.createElement(Button, { href: appUrl, style: { backgroundColor: '#2563eb', color: '#ffffff', borderRadius: '12px', padding: '14px 24px', fontWeight: 700, textDecoration: 'none' } }, 'Go to your dashboard')
    )
  );
}
