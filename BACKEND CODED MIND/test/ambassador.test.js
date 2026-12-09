const test = require('node:test');
const assert = require('node:assert/strict');
const Ambassador = require('../models/Ambassador');
const { optionalAuthenticate } = require('../middleware/auth');
const ambassadorController = require('../controllers/ambassadorController');
const { createAmbassadorId, createReadableReferralCode } = require('../utils/referralGenerator');
const { calculateCommissionAmount } = require('../services/ambassadorService');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

test('ambassador IDs use stable padded format', () => {
  assert.equal(createAmbassadorId(1), 'CMA-000001');
  assert.equal(createAmbassadorId(123456), 'CMA-123456');
});

test('referral codes are readable and unique by random suffix', () => {
  const first = createReadableReferralCode('Eric Mwansa');
  const second = createReadableReferralCode('Eric Mwansa');
  assert.match(first, /^ERICMWANSA[0-9A-F]{6}$/);
  assert.notEqual(first, second);
});

test('commission calculation uses decimal-safe minor units', () => {
  assert.equal(calculateCommissionAmount('500.00', '0.10'), '50.00');
  assert.equal(calculateCommissionAmount('100.25', '0.10'), '10.02');
  assert.equal(calculateCommissionAmount('0.05', '0.10'), '0.00');
});

test('ambassador schema omits yearOfStudy and expectedGraduationYear and allows unregistered applicants', () => {
  assert.equal(Ambassador.schema.path('academicInfo.yearOfStudy'), undefined);
  assert.equal(Ambassador.schema.path('academicInfo.expectedGraduationYear'), undefined);
  assert.equal(Ambassador.schema.path('userId').options.required, undefined);
  assert.equal(Ambassador.schema.path('userId').options.sparse, true);
  assert.equal(Ambassador.schema.path('firebaseUid').options.required, undefined);
  assert.equal(Ambassador.schema.path('firebaseUid').options.sparse, true);

  const doc = new Ambassador({
    ambassadorId: 'CMA-000001',
    personalInfo: {
      fullName: 'Alex Student',
      email: 'alex@example.com',
      phone: '+260970000000',
      whatsappNumber: '+260970000000'
    },
    academicInfo: {
      institution: 'Example University',
      programme: 'Computer Science'
    },
    marketingInfo: {
      reason: 'Support students on campus',
      preferredPromotionMethods: ['Campus promotions']
    },
    availability: {
      hoursPerWeek: 5,
      campusActivities: true
    },
    agreements: {
      termsAccepted: true,
      dataConsent: true
    }
  });

  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.userId, undefined);
  assert.equal(doc.firebaseUid, undefined);
});

test('optionalAuthenticate passes through when no token is provided', async () => {
  let nextCalled = false;
  const res = createMockRes();

  await optionalAuthenticate({ headers: {} }, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);

  nextCalled = false;
  await optionalAuthenticate({ headers: { authorization: 'Bearer null' } }, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, 200);
});

test('apply allows unregistered applicant without token and requires email', async (t) => {
  const missingEmailRes = createMockRes();
  await ambassadorController.apply({
    body: {
      fullName: 'Alex Student',
      phone: '+260970000000',
      whatsappNumber: '+260970000000',
      institution: 'Example University',
      programme: 'Computer Science',
      reason: 'Campus outreach',
      preferredPromotionMethods: ['Campus promotions'],
      hoursPerWeek: 5,
      campusActivities: true,
      termsAccepted: true,
      dataConsent: true
    }
  }, missingEmailRes);
  assert.equal(missingEmailRes.statusCode, 400);

  t.mock.method(Ambassador, 'findOne', async () => null);
  t.mock.method(Ambassador, 'countDocuments', async () => 0);
  t.mock.method(Ambassador.prototype, 'save', async function saveStub() {
    return this;
  });

  const res = createMockRes();
  await ambassadorController.apply({
    body: {
      fullName: 'Alex Student',
      email: 'Alex@Example.com',
      phone: '+260970000000',
      whatsappNumber: '+260970000000',
      institution: 'Example University',
      programme: 'Computer Science',
      reason: 'Campus outreach',
      preferredPromotionMethods: ['Campus promotions'],
      hoursPerWeek: 5,
      campusActivities: true,
      termsAccepted: true,
      dataConsent: true
    }
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.ambassador.personalInfo.email, 'alex@example.com');
  assert.equal(res.body.ambassador.userId, undefined);
  assert.equal(res.body.ambassador.firebaseUid, undefined);
  assert.equal(res.body.ambassador.academicInfo.yearOfStudy, undefined);
  assert.equal(res.body.ambassador.academicInfo.expectedGraduationYear, undefined);
});

test('apply rejects duplicate unregistered application by email', async (t) => {
  t.mock.method(Ambassador, 'findOne', async () => ({ status: 'pending' }));

  const res = createMockRes();
  await ambassadorController.apply({
    body: {
      fullName: 'Alex Student',
      email: 'alex@example.com',
      phone: '+260970000000',
      whatsappNumber: '+260970000000',
      institution: 'Example University',
      programme: 'Computer Science',
      reason: 'Campus outreach',
      preferredPromotionMethods: ['Campus promotions'],
      hoursPerWeek: 5,
      campusActivities: true,
      termsAccepted: true,
      dataConsent: true
    }
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.status, 'pending');
});
