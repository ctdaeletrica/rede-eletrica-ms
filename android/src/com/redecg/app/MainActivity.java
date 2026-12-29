package com.redecg.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;

/** Abre o mapa que vai dentro do APK (assets/www) em uma origem https, exigida pelo GPS. */
public class MainActivity extends Activity {
  // domínio reservado pelo Android para conteúdo local: nada é pedido à internet nele
  private static final String HOST = "appassets.androidplatform.net";
  private WebView web;
  private GeolocationPermissions.Callback pendente;
  private String origemPendente;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setGeolocationEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setUserAgentString(s.getUserAgentString() + " RedeCG/1.5");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!HOST.equals(u.getHost())) return null;
        String p = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
        try {
          return new WebResourceResponse(tipo(p), p.endsWith(".png") || p.endsWith(".woff2") ? null : "utf-8", getAssets().open("www" + p));
        } catch (IOException e) {
          return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (HOST.equals(u.getHost())) return false;
        if ("https".equals(u.getScheme())) {
          try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* sem navegador */ }
        }
        return true;
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onGeolocationPermissionsShowPrompt(String origem, GeolocationPermissions.Callback cb) {
        if (!("https://" + HOST + "/").equals(origem) && !("https://" + HOST).equals(origem)) { cb.invoke(origem, false, false); return; }
        if (temLocal()) { cb.invoke(origem, true, false); return; }
        pendente = cb; origemPendente = origem;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1);
      }
    });
    web.loadUrl("https://" + HOST + "/index.html");
  }

  private boolean temLocal() {
    return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
  }

  @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) {
    if (pendente != null) pendente.invoke(origemPendente, temLocal(), false);
    pendente = null;
  }

  // Voltar fecha a ficha aberta; na tela inicial, sai do aplicativo
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.voltar ? window.voltar() : false", r -> { if (!"true".equals(r)) finish(); });
  }

  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

  private static String tipo(String p) {
    if (p.endsWith(".html")) return "text/html";
    if (p.endsWith(".js")) return "text/javascript";
    if (p.endsWith(".css")) return "text/css";
    if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".woff2")) return "font/woff2";
    return "application/octet-stream";
  }
}
