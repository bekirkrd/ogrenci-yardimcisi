import http from 'k6/http';
import { sleep } from 'k6';
export const options = {
  scenarios: {
    normal: {
      executor: 'per-vu-iterations',
      vus: 10,
      iterations: 1,
      maxDuration: '90s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
    iterations: ['count==10'],
    'http_req_duration{name:login}': ['p(95)<300'],
    'http_req_duration{name:dashboard}': ['p(95)<300'],
  },
};
export default function () {
  const u = fixture.users[__VU - 1],
    [a, b] = fixture.hosts;
  let token = '';
  function request(host, name, path, data) {
    const r = http.request(
      data ? 'POST' : 'GET',
      host + path,
      data ? JSON.stringify(data) : null,
      {
        headers: {
          Origin: 'http://localhost:3000',
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        },
        tags: { name },
        timeout: '5s',
        redirects: 0,
      },
    );
    if (r.status < 200 || r.status >= 300)
      throw Error(name + ' status ' + r.status);
    return r;
  }
  sleep((__VU - 1) * 0.65);
  token = request(a, 'csrf', '/auth/csrf').json('csrfToken');
  token = request(a, 'login', '/auth/login', {
    email: u.email,
    password: fixture.password,
  }).json('csrfToken');
  request(
    a,
    'intent',
    '/student/assignments/' + fixture.id + '/submissions/files',
    {
      files: [
        {
          originalName: 'synthetic.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1024,
        },
      ],
    },
  );
  for (let i = 0; i < 10; i++) {
    request(b, 'dashboard', '/student/dashboard');
    request(a, 'courses', '/courses');
    request(b, 'assignments', '/student/assignments');
    request(
      a,
      'submissions',
      '/student/assignments/' + fixture.id + '/submission-versions',
    );
    if (i === 2)
      request(b, 'message', '/support/tickets/' + u.ticket + '/messages', {
        text: 'Synthetic message',
        clientId: u.clientId,
      });
    sleep(1);
  }
}
