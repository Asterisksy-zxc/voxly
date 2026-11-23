# Чтение отдельных файлов из большого zip по HTTP Range, без скачивания архива целиком.
import io, sys, zipfile, urllib.request

class HttpFile(io.RawIOBase):
    def __init__(self, url):
        self.url, self.pos = url, 0
        req = urllib.request.Request(url, method='HEAD')
        self.size = int(urllib.request.urlopen(req, timeout=60).headers['Content-Length'])
        self.cache = {}  # блоки по 1 МБ
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def _fetch(self, start, end):
        req = urllib.request.Request(self.url, headers={'Range': f'bytes={start}-{end - 1}'})
        for attempt in range(4):
            try: return urllib.request.urlopen(req, timeout=120).read()
            except Exception as e:
                if attempt == 3: raise
    def read(self, n=-1):
        if n < 0: n = self.size - self.pos
        n = min(n, self.size - self.pos)
        if n <= 0: return b''
        data = self._fetch(self.pos, self.pos + n) if n > 65536 else self._small(n)
        self.pos += len(data)
        return data
    def _small(self, n):
        B = 1 << 20
        out = b''
        p = self.pos
        while len(out) < n:
            b = p // B
            if b not in self.cache:
                if len(self.cache) > 16: self.cache.clear()
                self.cache[b] = self._fetch(b * B, min(self.size, (b + 1) * B))
            chunk = self.cache[b][p - b * B:]
            take = chunk[:n - len(out)]
            out += take; p += len(take)
        return out
    def readinto(self, b):
        d = self.read(len(b)); b[:len(d)] = d; return len(d)

def open_zip(url):
    return zipfile.ZipFile(io.BufferedReader(HttpFile(url), buffer_size=1 << 16))

if __name__ == '__main__':
    z = open_zip(sys.argv[1])
    names = z.namelist()
    print(len(names))
    for n in names:
        if not n.endswith('.mp4'): print('non-mp4:', n, z.getinfo(n).file_size)
    print(names[:3])
