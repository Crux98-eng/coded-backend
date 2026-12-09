const mongoose = require('mongoose');
const User = require('../models/User');
const Ambassador = require('../models/Ambassador');
const AmbassadorReferral = require('../models/AmbassadorReferral');
const AmbassadorCommission = require('../models/AmbassadorCommission');
const AmbassadorPayout = require('../models/AmbassadorPayout');
const AmbassadorPayoutDetail = require('../models/AmbassadorPayoutDetail');
const AmbassadorCommissionSetting = require('../models/AmbassadorCommissionSetting');
const { createAmbassadorId, createReadableReferralCode } = require('../utils/referralGenerator');
const { decimalString, getCommissionSettings } = require('../services/ambassadorService');
const mailing = require('../services/mailing');

function paginate(req) {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  return { page, limit, skip: (page - 1) * limit };
}

async function findAmbassadorForUser(req) {
  if (!req.user) return null;
  const conditions = [];
  if (req.user.mongoId) conditions.push({ userId: req.user.mongoId });
  if (req.user.uid) conditions.push({ firebaseUid: req.user.uid });
  if (req.user.email) {
    conditions.push({ 'personalInfo.email': String(req.user.email).trim().toLowerCase() });
  }
  if (conditions.length === 0) return null;
  return Ambassador.findOne({ $or: conditions });
}

exports.apply = async (req, res) => {
  try {
    const user = req.user?.mongoId ? await User.findById(req.user.mongoId) : null;

    const {
      fullName, email, phone, whatsappNumber, institution, programme, campus,
      reason, socialMediaPlatforms, instagramUsername,
      facebookProfile, tiktokUsername, preferredPromotionMethods,
      previousMarketingExperience, hoursPerWeek, campusActivities,
      termsAccepted, dataConsent
    } = req.body;

    const rawEmail = user?.email || req.user?.email || email;
    const normalizedEmail = rawEmail ? String(rawEmail).trim().toLowerCase() : '';

    if (!fullName || !normalizedEmail || !institution || !programme || !phone || !whatsappNumber ||
        !reason || !preferredPromotionMethods || termsAccepted !== true || dataConsent !== true ||
        hoursPerWeek == null || campusActivities == null) {
      return res.status(400).json({ error: 'Missing required ambassador application fields' });
    }

    const escapedEmail = normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const duplicateConditions = [{ 'personalInfo.email': new RegExp(`^${escapedEmail}$`, 'i') }];
    if (user?._id) duplicateConditions.push({ userId: user._id });
    if (req.user?.uid) duplicateConditions.push({ firebaseUid: req.user.uid });

    const existing = await Ambassador.findOne({ $or: duplicateConditions });
    if (existing) {
      return res.status(409).json({ error: 'Ambassador application already exists', status: existing.status });
    }

    const count = await Ambassador.countDocuments();
    let sequence = count + 1;
    let ambassadorId = createAmbassadorId(sequence++);
    while (await Ambassador.findOne({ ambassadorId })) {
      ambassadorId = createAmbassadorId(sequence++);
    }

    const ambassadorData = {
      ambassadorId,
      personalInfo: { fullName, email: normalizedEmail, phone, whatsappNumber },
      academicInfo: { institution, programme, campus: campus || '' },
      marketingInfo: {
        reason,
        socialMediaPlatforms: Array.isArray(socialMediaPlatforms) ? socialMediaPlatforms : [],
        instagramUsername: instagramUsername || '',
        facebookProfile: facebookProfile || '',
        tiktokUsername: tiktokUsername || '',
        preferredPromotionMethods: Array.isArray(preferredPromotionMethods) ? preferredPromotionMethods : [],
        previousMarketingExperience: previousMarketingExperience || ''
      },
      availability: { hoursPerWeek: Number(hoursPerWeek), campusActivities: Boolean(campusActivities) },
      agreements: { termsAccepted: true, dataConsent: true },
      status: 'pending'
    };

    if (user?._id) ambassadorData.userId = user._id;
    if (req.user?.uid) ambassadorData.firebaseUid = req.user.uid;

    const ambassador = new Ambassador(ambassadorData);
    await ambassador.save();
    res.status(201).json({ message: 'Ambassador application submitted', ambassador });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.me = async (req, res) => {
  const ambassador = await findAmbassadorForUser(req);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
  res.json({ ambassador });
};

exports.dashboard = async (req, res) => {
  try {
    const ambassador = await findAmbassadorForUser(req);
    if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
    if (ambassador.status !== 'approved') return res.status(403).json({ error: 'Ambassador is not approved' });

    const referrals = await AmbassadorReferral.find({ ambassadorId: ambassador._id }).populate('referredUserId', 'name email status subscription');
    const commissions = await AmbassadorCommission.find({ ambassadorId: ambassador._id });
    const commissionMinor = commissions.reduce((total, item) => {
      const [whole, fraction = ''] = decimalString(item.commissionAmount).split('.');
      return total + BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    }, 0n);
    const formatMinor = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
    const minorByStatus = (statuses) => commissions
      .filter(item => statuses.includes(item.status))
      .reduce((total, item) => {
        const [whole, fraction = ''] = decimalString(item.commissionAmount).split('.');
        return total + BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
      }, 0n);

    res.json({
      summary: {
        ambassadorId: ambassador.ambassadorId,
        referralCode: ambassador.referralCode,
        referralUrl: ambassador.referralUrl,
        status: ambassador.status,
        totalReferrals: referrals.length,
        totalRegisteredReferrals: referrals.filter(item => item.conversionStatus === 'registered').length,
        totalConvertedReferrals: referrals.filter(item => item.conversionStatus === 'converted').length,
        totalSuccessfulSubscriptions: referrals.filter(item => item.qualifyingSubscriptionId).length,
        totalCommissionsEarned: formatMinor(commissionMinor),
        pendingCommissions: formatMinor(minorByStatus(['pending'])),
        approvedCommissions: formatMinor(minorByStatus(['approved'])),
        paidCommissions: formatMinor(minorByStatus(['paid'])),
        outstandingBalance: formatMinor(minorByStatus(['pending', 'approved']))
      },
      referrals,
      commissions
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.referrals = async (req, res) => {
  const ambassador = await findAmbassadorForUser(req);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
  const { page, limit, skip } = paginate(req);
  const query = { ambassadorId: ambassador._id };
  if (req.query.status) query.conversionStatus = req.query.status;
  const [items, total] = await Promise.all([
    AmbassadorReferral.find(query).populate('referredUserId', 'name email status subscription').sort({ registeredAt: -1 }).skip(skip).limit(limit),
    AmbassadorReferral.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.commissions = async (req, res) => {
  const ambassador = await findAmbassadorForUser(req);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
  const { page, limit, skip } = paginate(req);
  const query = { ambassadorId: ambassador._id };
  if (req.query.status) query.status = req.query.status;
  const [items, total] = await Promise.all([
    AmbassadorCommission.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
    AmbassadorCommission.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.payouts = async (req, res) => {
  const ambassador = await findAmbassadorForUser(req);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
  const { page, limit, skip } = paginate(req);
  const [items, total] = await Promise.all([
    AmbassadorPayout.find({ ambassadorId: ambassador._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    AmbassadorPayout.countDocuments({ ambassadorId: ambassador._id })
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.savePayoutDetails = async (req, res) => {
  const ambassador = await findAmbassadorForUser(req);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador application not found' });
  if (ambassador.status !== 'approved') return res.status(403).json({ error: 'Payout details require an approved ambassador account' });

  const { paymentMethod, provider, accountHolderName, mobileMoneyNumber, bankAccountDetails } = req.body;
  const allowed = ['MTN Mobile Money', 'Airtel Money', 'Zamtel Kwacha', 'Bank transfer'];
  if (!allowed.includes(paymentMethod) || !accountHolderName) {
    return res.status(400).json({ error: 'Valid payment method and account holder name are required' });
  }
  if (paymentMethod === 'Bank transfer' && !bankAccountDetails) {
    return res.status(400).json({ error: 'Bank account details are required' });
  }
  if (paymentMethod !== 'Bank transfer' && !mobileMoneyNumber) {
    return res.status(400).json({ error: 'Mobile money number is required' });
  }

  const details = await AmbassadorPayoutDetail.findOneAndUpdate(
    { ambassadorId: ambassador._id },
    { paymentMethod, provider: provider || '', accountHolderName, mobileMoneyNumber: mobileMoneyNumber || '', bankAccountDetails: bankAccountDetails || '', verificationStatus: 'pending' },
    { upsert: true, new: true, runValidators: true }
  );
  res.json({ message: 'Payout details submitted for verification', details });
};

exports.adminList = async (req, res) => {
  const { page, limit, skip } = paginate(req);
  const query = {};
  if (req.query.status) query.status = req.query.status;
  if (req.query.search) {
    query.$or = [
      { ambassadorId: new RegExp(req.query.search, 'i') },
      { referralCode: new RegExp(req.query.search, 'i') },
      { 'personalInfo.fullName': new RegExp(req.query.search, 'i') }
    ];
  }
  const [items, total] = await Promise.all([
    Ambassador.find(query).populate('userId', 'name email uid status').sort({ applicationDate: -1 }).skip(skip).limit(limit),
    Ambassador.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.adminGet = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id).populate('userId', 'name email uid status');
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  res.json({ ambassador });
};

exports.approve = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  if (ambassador.status === 'approved') return res.status(409).json({ error: 'Ambassador is already approved' });

  let referralCode;
  do {
    referralCode = createReadableReferralCode(ambassador.personalInfo.fullName);
  } while (await Ambassador.exists({ referralCode }));

  const baseUrl = process.env.APP_URL || 'https://codedmastery.com';
  ambassador.referralCode = referralCode;
  ambassador.referralUrl = `${baseUrl.replace(/\/$/, '')}/register?ref=${encodeURIComponent(referralCode)}`;
  ambassador.status = 'approved';
  ambassador.approvedAt = new Date();
  ambassador.approvedBy = req.user.uid;
  ambassador.rejectionReason = '';
  await ambassador.save();
  if (ambassador.personalInfo?.email) {
    await mailing.sendAmbassadorApprovedEmail({
      email: ambassador.personalInfo.email,
      name: ambassador.personalInfo.fullName,
      ambassadorId: ambassador.ambassadorId,
      referralCode: ambassador.referralCode,
      referralUrl: ambassador.referralUrl
    });
  }
  res.json({ message: 'Ambassador approved', ambassador });
};

exports.reject = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  ambassador.status = 'rejected';
  ambassador.rejectionReason = String(req.body?.reason || '');
  ambassador.referralCode = undefined;
  ambassador.referralUrl = '';
  await ambassador.save();
  if (ambassador.personalInfo?.email) {
    await mailing.sendAmbassadorRejectedEmail({
      email: ambassador.personalInfo.email,
      name: ambassador.personalInfo.fullName,
      reason: ambassador.rejectionReason
    });
  }
  res.json({ message: 'Ambassador rejected', ambassador });
};

exports.suspend = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  ambassador.status = 'suspended';
  ambassador.suspendedAt = new Date();
  await ambassador.save();
  res.json({ message: 'Ambassador suspended', ambassador });
};

exports.reactivate = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  if (!ambassador.referralCode) return res.status(400).json({ error: 'Ambassador must have a referral code before reactivation' });
  ambassador.status = 'approved';
  ambassador.suspendedAt = null;
  await ambassador.save();
  res.json({ message: 'Ambassador reactivated', ambassador });
};

exports.adminPerformance = async (req, res) => {
  const ambassador = await Ambassador.findById(req.params.id);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });
  const [referrals, commissions] = await Promise.all([
    AmbassadorReferral.countDocuments({ ambassadorId: ambassador._id }),
    AmbassadorCommission.find({ ambassadorId: ambassador._id })
  ]);
  const converted = await AmbassadorReferral.countDocuments({ ambassadorId: ambassador._id, conversionStatus: 'converted' });
  res.json({ ambassador, referrals, converted, commissions });
};

exports.attachReferral = async ({ referralCode, referredUserId, referredFirebaseUid }) => {
  if (!referralCode) return null;
  const ambassador = await Ambassador.findOne({
    referralCode: String(referralCode).trim().toUpperCase(),
    status: 'approved'
  });
  if (!ambassador) return null;
  if (ambassador.firebaseUid && referredFirebaseUid && ambassador.firebaseUid === referredFirebaseUid) {
    const error = new Error('An ambassador cannot refer themselves');
    error.code = 'SELF_REFERRAL';
    throw error;
  }

  const existing = await AmbassadorReferral.findOne({ referredUserId });
  if (existing) return existing;

  return AmbassadorReferral.create({
    ambassadorId: ambassador._id,
    referredUserId,
    referredFirebaseUid,
    referralCode: ambassador.referralCode
  });
};

exports.adminCommissions = async (req, res) => {
  const { page, limit, skip } = paginate(req);
  const query = {};
  if (req.query.status) query.status = req.query.status;
  if (req.query.ambassadorId) query.ambassadorId = req.query.ambassadorId;
  const [items, total] = await Promise.all([
    AmbassadorCommission.find(query).populate('ambassadorId', 'ambassadorId personalInfo.fullName referralCode').sort({ createdAt: -1 }).skip(skip).limit(limit),
    AmbassadorCommission.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.approveCommission = async (req, res) => {
  const commission = await AmbassadorCommission.findOneAndUpdate(
    { _id: req.params.id, status: 'pending' },
    { $set: { status: 'approved', approvedAt: new Date(), approvedBy: req.user.uid } },
    { new: true }
  );
  if (!commission) return res.status(404).json({ error: 'Pending commission not found' });
  res.json({ message: 'Commission approved', commission });
};

exports.rejectCommission = async (req, res) => {
  const commission = await AmbassadorCommission.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ['pending', 'approved'] } },
    { $set: { status: 'rejected', rejectionReason: String(req.body.reason || ''), approvedAt: null, approvedBy: null } },
    { new: true }
  );
  if (!commission) return res.status(404).json({ error: 'Commission not found or already paid' });
  res.json({ message: 'Commission rejected', commission });
};

exports.createPayout = async (req, res) => {
  const { ambassadorId, commissionIds, paymentMethod, transactionReference, notes } = req.body;
  if (!mongoose.isValidObjectId(ambassadorId) || !Array.isArray(commissionIds) || commissionIds.length === 0) {
    return res.status(400).json({ error: 'Ambassador ID and commission IDs are required' });
  }
  const ambassador = await Ambassador.findById(ambassadorId);
  if (!ambassador) return res.status(404).json({ error: 'Ambassador not found' });

  const payoutDetails = await AmbassadorPayoutDetail.findOne({ ambassadorId, verificationStatus: 'verified' });
  if (!payoutDetails) {
    return res.status(400).json({ error: 'Ambassador payout details must be verified before payout' });
  }

  const allowed = ['MTN Mobile Money', 'Airtel Money', 'Zamtel Kwacha', 'Bank transfer'];
  if (!allowed.includes(paymentMethod)) return res.status(400).json({ error: 'Invalid payment method' });

  const commissions = await AmbassadorCommission.find({
    _id: { $in: commissionIds },
    ambassadorId,
    status: 'approved',
    payoutId: null
  });
  if (commissions.length !== commissionIds.length) {
    return res.status(409).json({ error: 'One or more commissions are unavailable for payout' });
  }

  const totalMinor = commissions.reduce((total, item) => {
    const [whole, fraction = ''] = decimalString(item.commissionAmount).split('.');
    return total + BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  }, 0n);
  const totalAmount = `${totalMinor / 100n}.${String(totalMinor % 100n).padStart(2, '0')}`;

  const payout = await AmbassadorPayout.create({
    ambassadorId,
    commissionIds,
    totalAmount,
    currency: commissions[0].currency,
    paymentMethod,
    transactionReference: transactionReference || '',
    status: 'processing',
    processedBy: req.user.uid,
    notes: notes || ''
  });
  await AmbassadorCommission.updateMany(
    { _id: { $in: commissionIds }, status: 'approved', payoutId: null },
    { $set: { payoutId: payout._id } }
  );
  res.status(201).json({ message: 'Payout created', payout });
};

exports.adminPayouts = async (req, res) => {
  const { page, limit, skip } = paginate(req);
  const query = {};
  if (req.query.status) query.status = req.query.status;
  if (req.query.ambassadorId) query.ambassadorId = req.query.ambassadorId;
  const [items, total] = await Promise.all([
    AmbassadorPayout.find(query).populate('ambassadorId', 'ambassadorId personalInfo.fullName').sort({ createdAt: -1 }).skip(skip).limit(limit),
    AmbassadorPayout.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.completePayout = async (req, res) => {
  const payout = await AmbassadorPayout.findOne({ _id: req.params.id, status: 'processing' });
  if (!payout) return res.status(404).json({ error: 'Processing payout not found' });
  if (!req.body.transactionReference) {
    return res.status(400).json({ error: 'Confirmed transaction reference is required' });
  }

  payout.status = 'completed';
  payout.transactionReference = req.body.transactionReference;
  payout.processedAt = new Date();
  payout.processedBy = req.user.uid;
  payout.notes = req.body.notes || payout.notes;
  await payout.save();
  await AmbassadorCommission.updateMany(
    { _id: { $in: payout.commissionIds }, payoutId: payout._id, status: 'approved' },
    { $set: { status: 'paid', paidAt: new Date(), payoutId: payout._id } }
  );
  res.json({ message: 'Payout completed and commissions marked paid', payout });
};

exports.adminReports = async (req, res) => {
  const filter = {};
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
    if (req.query.to) filter.createdAt.$lte = new Date(req.query.to);
  }

  const [totalAmbassadors, pending, approved, suspended, referrals, converted, commissions] = await Promise.all([
    Ambassador.countDocuments(filter),
    Ambassador.countDocuments({ ...filter, status: 'pending' }),
    Ambassador.countDocuments({ ...filter, status: 'approved' }),
    Ambassador.countDocuments({ ...filter, status: 'suspended' }),
    AmbassadorReferral.countDocuments(filter),
    AmbassadorReferral.countDocuments({ ...filter, conversionStatus: 'converted' }),
    AmbassadorCommission.find(filter)
  ]);

  let generatedMinor = 0n;
  let paidMinor = 0n;
  let outstandingMinor = 0n;
  for (const commission of commissions) {
    const [whole, fraction = ''] = decimalString(commission.commissionAmount).split('.');
    const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
    generatedMinor += minor;
    if (commission.status === 'paid') paidMinor += minor;
    if (['pending', 'approved'].includes(commission.status)) outstandingMinor += minor;
  }
  const formatMinor = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;

  const [topAmbassadors, institutions] = await Promise.all([
    AmbassadorReferral.aggregate([
      { $match: { conversionStatus: 'converted' } },
      { $group: { _id: '$ambassadorId', convertedReferrals: { $sum: 1 } } },
      { $sort: { convertedReferrals: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'ambassadors',
          localField: '_id',
          foreignField: '_id',
          as: 'ambassador'
        }
      },
      { $unwind: '$ambassador' },
      {
        $project: {
          _id: 0,
          ambassadorId: '$ambassador.ambassadorId',
          name: '$ambassador.personalInfo.fullName',
          convertedReferrals: 1
        }
      }
    ]),
    Ambassador.aggregate([
      { $match: { status: { $in: ['approved', 'suspended'] } } },
      { $group: { _id: '$academicInfo.institution', ambassadors: { $sum: 1 } } },
      { $sort: { ambassadors: -1 } },
      { $limit: 10 },
      { $project: { _id: 0, institution: '$_id', ambassadors: 1 } }
    ])
  ]);

  res.json({
    currency: process.env.AMBASSADOR_COMMISSION_CURRENCY || 'ZMW',
    totalAmbassadors,
    pendingApplications: pending,
    approvedAmbassadors: approved,
    suspendedAmbassadors: suspended,
    totalReferrals: referrals,
    successfulConversions: converted,
    conversionRate: referrals ? Number(((converted / referrals) * 100).toFixed(2)) : 0,
    totalCommissionsGenerated: formatMinor(generatedMinor),
    totalCommissionsPaid: formatMinor(paidMinor),
    outstandingCommissionLiabilities: formatMinor(outstandingMinor),
    topPerformingAmbassadors: topAmbassadors,
    institutionsProducingMostReferrals: institutions
  });
};

exports.updateCommissionSetting = async (req, res) => {
  const rate = String(req.body.commissionRate || '');
  if (!/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/.test(rate) || Number(rate) > 1) {
    return res.status(400).json({ error: 'Commission rate must be a decimal from 0 to 1' });
  }
  const setting = await AmbassadorCommissionSetting.findOneAndUpdate(
    { key: 'default' },
    { $set: { commissionRate: rate, currency: String(req.body.currency || 'ZMW').toUpperCase(), updatedBy: req.user.uid } },
    { upsert: true, new: true, runValidators: true }
  );
  res.json({ message: 'Commission setting updated', setting });
};

exports.reverseCommission = async (req, res) => {
  const commission = await AmbassadorCommission.findOne({
    _id: req.params.id,
    status: { $in: ['pending', 'approved'] }
  });
  if (!commission) return res.status(404).json({ error: 'Commission not found or already paid' });

  commission.status = 'reversed';
  commission.rejectionReason = String(req.body.reason || 'Refund, chargeback, or cancelled subscription');
  commission.payoutId = null;
  await commission.save();

  await AmbassadorReferral.updateOne(
    { _id: commission.referralId },
    { $set: { conversionStatus: 'cancelled', qualifyingSubscriptionId: null, convertedAt: null } }
  );
  res.json({ message: 'Commission reversed', commission });
};

exports.adminPayoutDetails = async (req, res) => {
  const { page, limit, skip } = paginate(req);
  const query = {};
  if (req.query.ambassadorId) query.ambassadorId = req.query.ambassadorId;
  if (req.query.verificationStatus) query.verificationStatus = req.query.verificationStatus;
  const [items, total] = await Promise.all([
    AmbassadorPayoutDetail.find(query).populate('ambassadorId', 'ambassadorId personalInfo.fullName status').sort({ updatedAt: -1 }).skip(skip).limit(limit),
    AmbassadorPayoutDetail.countDocuments(query)
  ]);
  res.json({ items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

exports.verifyPayoutDetails = async (req, res) => {
  const details = await AmbassadorPayoutDetail.findById(req.params.id);
  if (!details) return res.status(404).json({ error: 'Payout details not found' });
  if (!['verified', 'rejected'].includes(req.body.verificationStatus)) {
    return res.status(400).json({ error: 'verificationStatus must be verified or rejected' });
  }
  details.verificationStatus = req.body.verificationStatus;
  await details.save();
  res.json({ message: 'Payout details verification updated', details });
};
