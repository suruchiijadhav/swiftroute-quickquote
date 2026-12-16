// All business data is hardcoded and synthetic.

export const CITIES = ['Dubai', 'Abu Dhabi', 'Sharjah'];

export const FARES = [
  ['Dubai', 'Dubai', 60],
  ['Sharjah', 'Sharjah', 50],
  ['Abu Dhabi', 'Abu Dhabi', 60],
  ['Dubai', 'Sharjah', 90],
  ['Dubai', 'Abu Dhabi', 220],
  ['Sharjah', 'Abu Dhabi', 260],
];

// size decides the vehicle: small = bike, medium = van, large = truck.
export const ITEMS = {
  document: { fee: 0, size: 'small', plural: 'documents' },
  parcel: { fee: 10, size: 'small', plural: 'parcels' },
  box: { fee: 15, size: 'medium', plural: 'boxes' },
  TV: { fee: 40, size: 'medium', plural: 'TVs' },
  'washing machine': { fee: 80, size: 'large', plural: 'washing machines' },
  fridge: { fee: 100, size: 'large', plural: 'fridges' },
  sofa: { fee: 120, size: 'large', plural: 'sofas' },
  bed: { fee: 120, size: 'large', plural: 'beds' },
};

export const SURCHARGES = { sameDay: 0.5, morning: 0.1, fragile: 25 };

export const SLOTS = ['morning', 'afternoon', 'evening'];

// Days are relative to today so the demo behaves the same on any date.
export const FULLY_BOOKED = [
  { day: 1, slot: 'morning', vehicle: 'truck' },
  { day: 2, slot: 'afternoon', vehicle: 'van' },
];

export const TEMPLATE = `To give you an instant quote, please reply with:
When:
Items:
From:
To:`;

const customer = (time, text) => ({ from: 'customer', time, text });
const staff = (time, text) => ({ from: 'staff', time, text });

export const CONVERSATIONS = [
  {
    id: 'c1', name: 'Omar H.', phone: '971500000001',
    messages: [customer('09:12', 'Hi, need 3 boxes and a fridge moved Dubai to Abu Dhabi tomorrow morning')],
  },
  {
    id: 'c2', name: 'Priya N.', phone: '971500000002',
    messages: [customer('09:05', '2 cartns + washer frm shj to dxb tmrw pls')],
  },
  {
    id: 'c3', name: 'Lina K.', phone: '971500000003',
    messages: [
      customer('08:31', 'how much to move my sofa?'),
      staff('08:40', TEMPLATE),
      customer('08:52', 'When: Saturday\nItems: 1 sofa, 2 boxes\nFrom: Dubai\nTo: Sharjah'),
    ],
  },
  {
    id: 'c4', name: 'Yusuf A.', phone: '971500000004',
    messages: [customer('08:47', 'Urgent, one document Deira to Business Bay asap')],
  },
  {
    id: 'c5', name: 'Maria S.', phone: '971500000005',
    messages: [customer('08:20', 'Can you deliver 2 boxes to Al Ain on Friday?')],
  },
];
