/*
 * L'arbitre Claude — le téléphone qui arbitre (l'hôte) lui demande son avis
 * sur les réponses que le dictionnaire du jeu ne connaît pas.
 *
 * La demande passe par le relais GGgames (dossier relay/), qui détient la
 * clé de l'API : aucune clé n'est jamais stockée dans l'application. Sans
 * réseau, sans relais à jour ou sans clé posée, la promesse échoue vite et
 * le jeu reprend son arbitrage habituel : rien n'est jamais bloqué.
 *
 *   GG.claude.arbitrer('B', [{c:'animal', m:'Babouin'}, …])
 *     → Promise<[{ok:true, r:'singe d’Afrique'} | null, …]>   (même ordre)
 *
 * Les verdicts sont gardés sur le téléphone : un mot déjà jugé pour une
 * catégorie et une lettre ne repart pas en ligne.
 */
(function (root) {
  'use strict';
  var GG = root.GG || (root.GG = {});

  var CLE_CACHE = 'gg-arbitre-v1';
  var MAX_CACHE = 3000;
  var DELAI = 15000;
  var MAX_ITEMS = 60;

  /* l'adresse web du relais (celle des parties en ligne, en https).
     En local (tests, développement), seulement si un relais est réglé à
     la main : jamais d'appel payant par mégarde depuis un poste de travail. */
  function base() {
    var s = '';
    try {
      var h = root.location && root.location.hostname;
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(h || '') && !root.localStorage.getItem('gg-relais')) return '';
    } catch (e) {}
    try { s = GG.Online && GG.Online.serveur ? GG.Online.serveur() : ''; } catch (e) {}
    return String(s || '').replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:').replace(/\/+$/, '');
  }

  function normaliser(m) {
    var s = String(m || '').toUpperCase();
    if (s.normalize) s = s.normalize('NFD');
    return s.replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  }
  function cle(lettre, it) { return it.c + '|' + lettre + '|' + normaliser(it.m); }

  var memo = null;
  function cache() {
    if (memo) return memo;
    memo = {};
    try {
      var o = JSON.parse(root.localStorage.getItem(CLE_CACHE) || '{}');
      if (o && typeof o === 'object') memo = o;
    } catch (e) {}
    return memo;
  }
  function retenir(k, v) {
    var c = cache();
    c[k] = { ok: !!v.ok, r: String(v.r || '').slice(0, 60) };
    var ks = Object.keys(c);
    if (ks.length > MAX_CACHE) ks.slice(0, ks.length - MAX_CACHE).forEach(function (x) { delete c[x]; });
    try { root.localStorage.setItem(CLE_CACHE, JSON.stringify(c)); } catch (e) {}
  }

  function envoyer(lettre, items) {
    return new Promise(function (resolve, reject) {
      var url = base();
      if (!url || typeof root.fetch !== 'function') { reject(new Error('pas de relais')); return; }
      if (root.navigator && root.navigator.onLine === false) { reject(new Error('hors ligne')); return; }
      var ctrl = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      var fini = false;
      var minuteur = setTimeout(function () {
        if (fini) return;
        fini = true;
        try { if (ctrl) ctrl.abort(); } catch (e) {}
        reject(new Error('délai dépassé'));
      }, DELAI);
      // text/plain : une requête « simple », sans aller-retour préalable
      root.fetch(url + '/arbitre', {
        method: 'POST',
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ lettre: lettre, items: items }),
        signal: ctrl ? ctrl.signal : undefined,
        cache: 'no-store'
      }).then(function (rep) {
        return rep.json().catch(function () { return { ok: false, erreur: 'HTTP ' + rep.status }; });
      }).then(function (j) {
        if (fini) return;
        fini = true;
        clearTimeout(minuteur);
        if (!j || !j.ok || !Array.isArray(j.v)) { reject(new Error((j && j.erreur) || 'arbitre indisponible')); return; }
        resolve(j.v);
      }, function (e) {
        if (fini) return;
        fini = true;
        clearTimeout(minuteur);
        reject(e || new Error('réseau'));
      });
    });
  }

  function arbitrer(lettre, items) {
    lettre = String(lettre || '');
    items = (items || []).slice(0, MAX_ITEMS).map(function (it) {
      return { c: String(it.c), m: String(it.m || '').replace(/\s+/g, ' ').trim().slice(0, 40) };
    });
    var c = cache();
    var res = items.map(function (it) { var v = c[cle(lettre, it)]; return v ? { ok: v.ok, r: v.r } : null; });
    var manque = [];
    items.forEach(function (it, k) { if (!res[k] && it.m) manque.push(k); });
    if (!manque.length) return Promise.resolve(res);
    return envoyer(lettre, manque.map(function (k) { return items[k]; })).then(function (v) {
      manque.forEach(function (k, j) {
        var x = v[j];
        if (!x || typeof x.ok !== 'boolean') return;
        res[k] = { ok: x.ok, r: String(x.r || '').slice(0, 60) };
        retenir(cle(lettre, items[k]), res[k]);
      });
      return res;
    });
  }

  GG.claude = {
    arbitrer: arbitrer,
    base: base,
    _normaliser: normaliser,
    _oublier: function () { memo = {}; try { root.localStorage.removeItem(CLE_CACHE); } catch (e) {} }
  };
})(typeof self !== 'undefined' ? self : globalThis);
