import http from 'http';

function makeRequest(method, path, data = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const postData = data ? JSON.stringify(data) : '';
    const reqHeaders = {
      'Content-Type': 'application/json',
      ...headers
    };
    if (postData) {
      reqHeaders['Content-Length'] = Buffer.byteLength(postData);
    }

    const options = {
      hostname: 'localhost',
      port: 5000,
      path: `/api${path}`,
      method: method,
      headers: reqHeaders,
      timeout: 10000
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ status: res.statusCode, data: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timed out'));
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

async function runTests() {
  console.log('========================================================');
  console.log('PAYVERSE COMPREHENSIVE INPUT VALIDATION TEST SUITE');
  console.log('========================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, message, details = '') {
    if (condition) {
      console.log(`✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(`❌ FAIL: ${message} ${details ? '- ' + details : ''}`);
      failed++;
    }
  }

  try {
    // ------------------------------------------------------------------
    // TEST GROUP 1: AUTH / CHECK-USER & SEND-OTP VALIDATION
    // ------------------------------------------------------------------
    console.log('--- 1. Testing Phone Number Validations (check-user & send-otp) ---');

    // 1.1 Phone starting with invalid digit (e.g. 5)
    const check1 = await makeRequest('POST', '/auth/check-user', { phone: '5987654321' });
    assert(check1.status === 400 && check1.data?.message?.includes('10-digit Indian mobile'),
      'Reject phone starting with 5 (must be 6-9)');

    // 1.2 Phone with less than 10 digits
    const check2 = await makeRequest('POST', '/auth/check-user', { phone: '98765' });
    assert(check2.status === 400, 'Reject phone with < 10 digits');

    // 1.3 Send OTP with invalid phone
    const otp1 = await makeRequest('POST', '/auth/send-otp', { phone: '1234567890' });
    assert(otp1.status === 400, 'Reject OTP send to invalid Indian mobile pattern');

    // 1.4 Send OTP with valid phone
    const otp2 = await makeRequest('POST', '/auth/send-otp', { phone: '9876543210' });
    assert(otp2.status === 200 && otp2.data?.success === true, 'Accept valid Indian mobile 9876543210 for OTP');

    // ------------------------------------------------------------------
    // TEST GROUP 2: USER REGISTRATION VALIDATIONS
    // ------------------------------------------------------------------
    console.log('\n--- 2. Testing User Registration Validations (/register) ---');

    // 2.1 Invalid Name (has numbers/symbols)
    const reg1 = await makeRequest('POST', '/auth/register', {
      name: 'User123#$',
      phone: '9876543210',
      email: 'test@payverse.com',
      password: 'password123',
      pin: '1234'
    });
    assert(reg1.status === 400 && reg1.data?.message?.includes('letters and spaces'),
      'Reject registration with numeric/symbolic name');

    // 2.2 Short Name (< 2 chars)
    const reg2 = await makeRequest('POST', '/auth/register', {
      name: 'A',
      phone: '9876543210',
      email: 'test@payverse.com',
      password: 'password123',
      pin: '1234'
    });
    assert(reg2.status === 400, 'Reject registration with name length < 2');

    // 2.3 Invalid Phone on Registration
    const reg3 = await makeRequest('POST', '/auth/register', {
      name: 'Valid Name',
      phone: '4123456789',
      email: 'test@payverse.com',
      password: 'password123',
      pin: '1234'
    });
    assert(reg3.status === 400 && reg3.data?.message?.includes('Indian mobile'),
      'Reject registration with invalid phone pattern');

    // 2.4 Short Password (< 6 chars)
    const reg4 = await makeRequest('POST', '/auth/register', {
      name: 'Valid Name',
      phone: '9876543210',
      email: 'test@payverse.com',
      password: '123',
      pin: '1234'
    });
    assert(reg4.status === 400 && reg4.data?.message?.includes('at least 6 characters'),
      'Reject registration with password < 6 characters');

    // 2.5 Invalid PIN (letters / not 4 digits)
    const reg5 = await makeRequest('POST', '/auth/register', {
      name: 'Valid Name',
      phone: '9876543210',
      email: 'test@payverse.com',
      password: 'password123',
      pin: '12ab'
    });
    assert(reg5.status === 400 && reg5.data?.message?.includes('exactly 4 numeric digits'),
      'Reject registration with non-numeric PIN');

    // 2.6 Invalid PayVerse ID characters
    const reg6 = await makeRequest('POST', '/auth/register', {
      name: 'Valid Name',
      phone: '9876543210',
      email: 'test@payverse.com',
      password: 'password123',
      pin: '1234',
      payverseId: 'bad!id#@payverse'
    });
    assert(reg6.status === 400 && reg6.data?.message?.includes('alphanumeric'),
      'Reject registration with invalid characters in payverseId');

    // ------------------------------------------------------------------
    // TEST GROUP 3: WALLET TRANSFER VALIDATIONS (/transfer)
    // ------------------------------------------------------------------
    console.log('\n--- 3. Testing Wallet Transfer Validations (/transfer) ---');

    // First login as Shital Barhate to get JWT token
    const loginRes = await makeRequest('POST', '/auth/login', {
      identifier: '9876543210',
      password: 'password123'
    });

    const token = loginRes.data?.token;
    assert(loginRes.status === 200 && Boolean(token), 'Login as Shital to get auth token');

    const authHeaders = { Authorization: `Bearer ${token}` };

    // 3.1 Negative amount
    const tx1 = await makeRequest('POST', '/wallet/transfer', {
      amount: -100,
      recipient: 'nidhibarhate@payverse',
      pin: '1234'
    }, authHeaders);
    assert(tx1.status === 400 && tx1.data?.message?.includes('at least ₹1'),
      'Reject negative transfer amount');

    // 3.2 Zero amount
    const tx2 = await makeRequest('POST', '/wallet/transfer', {
      amount: 0,
      recipient: 'nidhibarhate@payverse',
      pin: '1234'
    }, authHeaders);
    assert(tx2.status === 400 && tx2.data?.message?.includes('at least ₹1'),
      'Reject zero transfer amount');

    // 3.3 Amount > ₹10,000 (teen safety limit)
    const tx3 = await makeRequest('POST', '/wallet/transfer', {
      amount: 15000,
      recipient: 'nidhibarhate@payverse',
      pin: '1234'
    }, authHeaders);
    assert(tx3.status === 400 && tx3.data?.message?.includes('10,000'),
      'Reject transfer amount exceeding ₹10,000');

    // 3.4 NaN / non-numeric amount
    const tx4 = await makeRequest('POST', '/wallet/transfer', {
      amount: 'invalid_amount',
      recipient: 'nidhibarhate@payverse',
      pin: '1234'
    }, authHeaders);
    assert(tx4.status === 400 && tx4.data?.message?.includes('valid number'),
      'Reject NaN transfer amount');

    // 3.5 Empty recipient
    const tx5 = await makeRequest('POST', '/wallet/transfer', {
      amount: 50,
      recipient: '',
      pin: '1234'
    }, authHeaders);
    assert(tx5.status === 400 && tx5.data?.message?.includes('Recipient'),
      'Reject transfer with empty recipient');

    // 3.6 Invalid PIN format (3 digits)
    const tx6 = await makeRequest('POST', '/wallet/transfer', {
      amount: 50,
      recipient: 'nidhibarhate@payverse',
      pin: '123'
    }, authHeaders);
    assert(tx6.status === 400 && tx6.data?.message?.includes('4 numeric digits'),
      'Reject transfer with non-4-digit PIN');

    // 3.7 Incorrect PIN (e.g. 9999 when DB pin is 1234)
    const tx7 = await makeRequest('POST', '/wallet/transfer', {
      amount: 50,
      recipient: 'nidhibarhate@payverse',
      pin: '9999'
    }, authHeaders);
    assert(tx7.status === 400 && tx7.data?.message?.includes('Incorrect 4-digit PIN'),
      'Reject transfer with incorrect PIN against database entry');

    // 3.8 Transfer to self (Shital to Shital)
    const tx8 = await makeRequest('POST', '/wallet/transfer', {
      amount: 50,
      recipient: '9876543210',
      pin: '1234'
    }, authHeaders);
    assert(tx8.status === 400 && tx8.data?.message?.includes('yourself'),
      'Reject transfer to self');

    // 3.9 Transfer amount exceeding balance (e.g. ₹9,999 when balance is lower)
    const balRes = await makeRequest('GET', '/wallet/balance', null, authHeaders);
    const currentBalance = balRes.data?.balance ?? 0;
    console.log(`Current Shital balance: ₹${currentBalance}`);

    const tx9 = await makeRequest('POST', '/wallet/transfer', {
      amount: currentBalance + 5000,
      recipient: 'nidhibarhate@payverse',
      pin: '1234'
    }, authHeaders);
    assert(tx9.status === 400 && tx9.data?.message?.includes('Insufficient balance'),
      'Reject transfer with insufficient funds (atomic balance check)');

    // 3.10 Valid transfer (₹5 from Shital to Nidhi with correct PIN)
    if (currentBalance >= 5) {
      const tx10 = await makeRequest('POST', '/wallet/transfer', {
        amount: 5,
        recipient: 'nidhibarhate@payverse',
        pin: '1234'
      }, authHeaders);
      assert(tx10.status === 200 && tx10.data?.success === true,
        'Accept valid transfer (₹5 to Nidhi Barhate with correct PIN)');
      console.log(`Transfer response: ${tx10.data?.message}, New Balance: ₹${tx10.data?.balance}`);
    }

    console.log('\n========================================================');
    console.log(`TOTAL TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
    console.log('========================================================');

    if (failed === 0) {
      console.log('\n🎉 ALL INPUT VALIDATIONS PASSED 100%!');
      process.exit(0);
    } else {
      console.error(`\n❌ ${failed} test(s) failed.`);
      process.exit(1);
    }
  } catch (err) {
    console.error('Test execution error:', err);
    process.exit(1);
  }
}

runTests();
