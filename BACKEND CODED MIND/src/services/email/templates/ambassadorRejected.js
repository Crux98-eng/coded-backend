import React from 'react';
import { Section, Text } from '@react-email/components';
import Layout from './layout.js';

/**
 * Email template for applicants whose ambassador application was rejected.
 * @param {{name?: string, reason?: string}} props
 */
export default function AmbassadorRejectedEmail({ name = 'there', reason = '' }) {
  const supportEmail = process.env.SUPPORT_EMAIL || 'sakalaeric87@gmail.com';
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

  return React.createElement(Layout, null,
    React.createElement(Section, { style: { textAlign: 'center', padding: '0 0 24px' } },
      React.createElement(Text, { style: { margin: 0, fontSize: '18px', color: '#ef4444', fontWeight: 700 } }, 'Application update'),
      React.createElement(Text, { style: { margin: '16px 0 0', fontSize: '28px', fontWeight: 700, color: '#0f172a' } }, `Hi ${name}, your application was not approved`),
      React.createElement(Text, { style: { margin: '16px 0 0', fontSize: '16px', color: '#475569' } }, 'Thank you for applying to the Coded Mastery Ambassador programme. After reviewing your application, we are unable to approve it at this time.')
    ),
    trimmedReason
      ? React.createElement(Section, { style: { backgroundColor: '#fef2f2', borderRadius: '18px', padding: '24px', margin: '0 0 24px', border: '1px solid #fecaca' } },
          React.createElement(Text, { style: { margin: 0, fontSize: '14px', fontWeight: 700, color: '#991b1b' } }, 'Reason'),
          React.createElement(Text, { style: { margin: '10px 0 0', fontSize: '15px', color: '#475569' } }, trimmedReason)
        )
      : null,
    React.createElement(Section, { style: { marginTop: '8px', textAlign: 'center' } },
      React.createElement(Text, { style: { margin: 0, fontSize: '15px', color: '#475569' } },
        'Questions? Contact us at ',
        React.createElement('a', { href: `mailto:${supportEmail}`, style: { color: '#2563eb', textDecoration: 'none' } }, supportEmail),
        '.'
      )
    )
  );
}
