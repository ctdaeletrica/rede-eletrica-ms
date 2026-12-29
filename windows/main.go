// Rede MS para Windows: serve o mapa embutido só para este computador e abre
// em janela própria do Edge ou do Chrome. Fecha sozinho quando a janela fecha.
package main

import (
	"embed"
	"errors"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed all:www
var arquivos embed.FS

const (
	versao = "1.10"
	// porta fixa: os projetos salvos ficam presos ao endereço da página
	porta  = "47318"
	host   = "127.0.0.1:" + porta
	pagina = "http://" + host + "/"
)

var (
	mu     sync.Mutex
	janela int
	ultima = time.Now()
)

func conta(n int) { mu.Lock(); janela += n; ultima = time.Now(); mu.Unlock() }

func servidor(sair chan<- struct{}) http.Handler {
	www, _ := fs.Sub(arquivos, "www")
	estatico := http.FileServer(http.FS(www))
	inicial, _ := fs.ReadFile(www, "index.html")
	comSinal := []byte(strings.Replace(string(inicial), "</body>", "<script>new EventSource('/__viva')</script></body>", 1))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// recusa pedidos que cheguem por outro nome de site
		if r.Host != host {
			http.Error(w, "", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		switch r.URL.Path {
		case "/__versao":
			w.Write([]byte("redecg " + versao))
		case "/__sair": // uma versão mais nova pede a vez; outro site não consegue mandar este cabeçalho
			if r.Method == http.MethodPost && r.Header.Get("X-RedeCG") == "sair" {
				select {
				case sair <- struct{}{}:
				default:
				}
			}
		case "/__viva":
			w.Header().Set("Content-Type", "text/event-stream")
			f, ok := w.(http.Flusher)
			if !ok {
				return
			}
			conta(1)
			defer conta(-1)
			t := time.NewTicker(20 * time.Second)
			defer t.Stop()
			for {
				if _, e := w.Write([]byte(": ok\n\n")); e != nil {
					return
				}
				f.Flush()
				select {
				case <-r.Context().Done():
					return
				case <-t.C:
				}
			}
		case "/", "/index.html":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(comSinal)
		default:
			estatico.ServeHTTP(w, r)
		}
	})
}

func aberta() string {
	c := http.Client{Timeout: 2 * time.Second}
	r, e := c.Get(pagina + "__versao")
	if e != nil {
		return ""
	}
	defer r.Body.Close()
	b := make([]byte, 40)
	n, _ := r.Body.Read(b)
	if s, ok := strings.CutPrefix(string(b[:n]), "redecg "); ok {
		return s
	}
	return ""
}

func abre() error {
	for _, nav := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			if os.Getenv(v) == "" {
				continue
			}
			p := filepath.Join(os.Getenv(v), nav)
			if _, e := os.Stat(p); e != nil {
				continue
			}
			perfil := filepath.Join(os.Getenv("LOCALAPPDATA"), "RedeCG", strings.TrimSuffix(filepath.Base(p), ".exe"))
			if exec.Command(p, "--app="+pagina, "--user-data-dir="+perfil, "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--window-size=1400,900").Start() == nil {
				return nil
			}
		}
	}
	return navegadorPadrao(pagina)
}

func main() {
	// o Windows pode ter estes tipos trocados no registro
	for e, t := range map[string]string{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json"} {
		mime.AddExtensionType(e, t)
	}
	l, e := net.Listen("tcp4", host)
	if e != nil {
		v := aberta()
		if v == versao {
			if abre() != nil {
				aviso("Não consegui abrir o navegador. Abra este endereço: " + pagina)
			}
			return
		}
		if v != "" {
			q, _ := http.NewRequest(http.MethodPost, pagina+"__sair", nil)
			q.Header.Set("X-RedeCG", "sair")
			if r, e := (&http.Client{Timeout: 2 * time.Second}).Do(q); e == nil {
				r.Body.Close()
			}
			for i := 0; i < 20 && e != nil; i++ {
				time.Sleep(200 * time.Millisecond)
				l, e = net.Listen("tcp4", host)
			}
		}
		if e != nil {
			aviso("Outro programa está usando a porta " + porta + ". Reinicie o computador e abra de novo.")
			return
		}
	}
	sair := make(chan struct{}, 1)
	s := &http.Server{Handler: servidor(sair), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if e := s.Serve(l); e != nil && !errors.Is(e, http.ErrServerClosed) {
			sair <- struct{}{}
		}
	}()
	if os.Getenv("REDECG_TESTE") == "" && abre() != nil {
		aviso("Não consegui abrir o navegador. Abra este endereço: " + pagina)
	}
	inicio := time.Now()
	for {
		select {
		case <-sair:
			s.Close()
			return
		case <-time.After(time.Second):
			mu.Lock()
			fim := janela == 0 && time.Since(ultima) > 10*time.Second && time.Since(inicio) > 60*time.Second
			mu.Unlock()
			if fim {
				s.Close()
				return
			}
		}
	}
}
