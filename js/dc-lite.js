/* Malý prekladač návrhov Bubikine Poklady: šablóna + logika stránky -> živá stránka. */
(function () {
  'use strict';
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;

  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^(['"]).*\1$/.test(path)) return path.slice(1, -1);
    var parts = path.split('.');
    var v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }
  function str(v) { return v == null ? '' : String(v); }
  function interp(text, scope) { return text.replace(HOLE, function (_, p) { return str(lookup(p, scope)); }); }

  function renderNodes(nodes, scope, out) {
    for (var i = 0; i < nodes.length; i++) renderNode(nodes[i], scope, out);
    return out;
  }
  function renderNode(node, scope, out) {
    if (node.nodeType === 3) { out.push(document.createTextNode(interp(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'sc-for') {
      var m = WHOLE.exec(node.getAttribute('list') || '');
      var list = m ? lookup(m[1], scope) : [];
      var as = node.getAttribute('as') || 'item';
      (list || []).forEach(function (item, idx) {
        var s = Object.create(scope); s[as] = item; s.$index = idx;
        renderNodes(node.childNodes, s, out);
      });
      return;
    }
    if (tag === 'sc-if') {
      var mm = WHOLE.exec(node.getAttribute('value') || '');
      if (mm && lookup(mm[1], scope)) renderNodes(node.childNodes, scope, out);
      return;
    }
    var el = node.namespaceURI === 'http://www.w3.org/1999/xhtml'
      ? document.createElement(tag) : document.createElementNS(node.namespaceURI, node.tagName);
    el.__h = null;
    for (var a = 0; a < node.attributes.length; a++) {
      var at = node.attributes[a], name = at.name, val = at.value;
      if (name.indexOf('hint-') === 0) continue;
      var w = WHOLE.exec(val);
      if (/^on[a-z]+$/i.test(name) && w) {
        var fn = lookup(w[1], scope);
        if (typeof fn === 'function') { el.__h = el.__h || {}; el.__h[name.slice(2).toLowerCase()] = fn; }
        continue;
      }
      var v = w ? lookup(w[1], scope) : (val.indexOf('{{') >= 0 ? interp(val, scope) : val);
      if (v === false || v == null) continue;
      try { el.setAttribute(name, v === true ? '' : str(v)); } catch (e) {}
    }
    var kids = renderNodes(node.childNodes, scope, []);
    for (var k = 0; k < kids.length; k++) el.appendChild(kids[k]);
    out.push(el);
  }

  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.parentNode.replaceChild(b, a); return; }
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    var i, at;
    for (i = a.attributes.length - 1; i >= 0; i--) {
      at = a.attributes[i];
      if (at.name === 'open' && a.localName === 'details') continue;
      if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    }
    for (i = 0; i < b.attributes.length; i++) {
      at = b.attributes[i];
      if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    }
    a.__h = b.__h;
    if ((a.localName === 'input' || a.localName === 'textarea') && document.activeElement !== a && b.hasAttribute('value')) {
      if (a.value !== b.getAttribute('value')) a.value = b.getAttribute('value');
    }
    morphChildren(a, b);
  }
  function morphChildren(a, b) {
    var ac = Array.prototype.slice.call(a.childNodes), bc = Array.prototype.slice.call(b.childNodes);
    var n = Math.min(ac.length, bc.length), i;
    for (i = 0; i < n; i++) morph(ac[i], bc[i]);
    for (i = n; i < bc.length; i++) a.appendChild(bc[i]);
    for (i = n; i < ac.length; i++) a.removeChild(ac[i]);
  }

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    var p = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = Object.assign({}, this.state, p);
    if (this.__render) this.__render();
  };
  DCLogic.prototype.forceUpdate = function () { if (this.__render) this.__render(); };
  window.DCLogic = DCLogic;

  window.mountDC = function (root, tpl, Comp) {
    var inst = new Comp({});
    var queued = false;
    function draw() {
      queued = false;
      var vals = inst.renderVals ? inst.renderVals() : {};
      var fresh = document.createElement('div');
      renderNodes(tpl.content.childNodes, vals, []).forEach(function (n) { fresh.appendChild(n); });
      morphChildren(root, fresh);
    }
    inst.__render = function () { if (!queued) { queued = true; requestAnimationFrame(draw); } };
    ['click', 'input', 'change', 'submit'].forEach(function (type) {
      root.addEventListener(type, function (e) {
        var n = e.target;
        while (n && n !== root) {
          if (n.__h && n.__h[type]) { if (type === 'submit') e.preventDefault(); n.__h[type](e); return; }
          n = n.parentNode;
        }
      });
    });
    draw();
    if (inst.componentDidMount) inst.componentDidMount();
    return inst;
  };
})();
