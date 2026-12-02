import { PassThrough } from 'node:stream';

export function mockReqRes({
  method = 'GET',
  url = '/',
  body = {},
  params = {},
  query = {},
  headers = {},
  user = null,
  file = null
} = {}) {
  const req = {
    method,
    originalUrl: url,
    url,
    path: url.split('?')[0],
    baseUrl: '',
    body,
    params,
    query,
    headers: { ...headers },
    user,
    file,
    socket: { remoteAddress: '127.0.0.1' },
    get(name) {
      return this.headers[name.toLowerCase()];
    }
  };

  let statusCode = 200;
  let responseData = null;
  let sentHeaders = {};
  let sentFilePath = null;
  const responseChunks = [];

  const res = new PassThrough();
  res.on('data', chunk => responseChunks.push(Buffer.from(chunk)));
  res.on('data', () => { res.headersSent = true; });
  Object.assign(res, {
    headersSent: false,
    status(code) {
      statusCode = code;
      return res;
    },
    json(data) {
      responseData = data;
      return res;
    },
    send(data) {
      responseData = data;
      return res;
    },
    setHeader(key, value) {
      sentHeaders[key] = value;
      return res;
    },
    sendFile(filePath) {
      sentFilePath = filePath;
      return res;
    },
    download(filePath, filename) {
      sentFilePath = filePath;
      return res;
    }
  });

  return {
    req,
    res,
    getStatus: () => statusCode,
    getData: () => responseData,
    getSentHeaders: () => sentHeaders,
    getSentFilePath: () => sentFilePath,
    getBody: () => Buffer.concat(responseChunks)
  };
}
