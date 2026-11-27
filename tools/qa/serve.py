# Static server for .cloudflare-pages-dist (unknown paths -> /404.html). Usage: python3 serve.py <dir> <port>
import http.server, socketserver, os, sys
root=sys.argv[1]; port=int(sys.argv[2])
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a,directory=root,**k)
    def log_message(s,*a): pass
    def send_head(s):
        p=s.translate_path(s.path)
        if os.path.isdir(p) and not s.path.split('?')[0].endswith('/'):
            pass
        if not os.path.exists(p.split('?')[0]) and not os.path.isdir(p):
            s.path='/404.html'
        return super().send_head()
socketserver.ThreadingTCPServer.allow_reuse_address=True
with socketserver.ThreadingTCPServer(('127.0.0.1',port),H) as srv: srv.serve_forever()
