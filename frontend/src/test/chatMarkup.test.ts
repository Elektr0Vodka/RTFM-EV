import { describe, expect, it } from 'vitest';

import {
  findQuotedMessage,
  hasMarkup,
  parseChatMarkup,
  parseQuoteReply,
  plainMessageText,
  quoteSourceText,
  resolveReplyQuote,
  stripChatMarkup,
  type MarkupNode,
} from '../utils/chatMarkup';

// Compact form of a parse for readable expectations: text as-is, spans as
// "<style>(...)", colour spans as "<r>(...)", mono as "`...`", atoms as "{n}".
function show(nodes: MarkupNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.value;
        case 'atom':
          return `{${node.index}}`;
        case 'mono':
          return `\`${node.value}\``;
        case 'span':
          return `<${node.colour ?? node.style}>(${show(node.children)})`;
      }
    })
    .join('');
}

const parse = (text: string, ranges: Array<[number, number]> = []) =>
  show(parseChatMarkup(text, ranges));

describe('parseChatMarkup', () => {
  it('parses each style', () => {
    expect(parse('a **b** c')).toBe('a <bold>(b) c');
    expect(parse('a __b__ c')).toBe('a <italic>(b) c');
    expect(parse('a _b_ c')).toBe('a <underline>(b) c');
    expect(parse('a ~~b~~ c')).toBe('a <strike>(b) c');
    expect(parse('a ```b``` c')).toBe('a `b` c');
  });

  it('parses every colour key, longest first', () => {
    for (const key of ['lb', 'bk', 'gr', 'r', 'g', 'b', 'y', 'o', 'p', 'w']) {
      expect(parse(`x [${key}]hi[/${key}] y`)).toBe(`x <${key}>(hi) y`);
    }
    expect(parse('[b]blue[/b] [bk]black[/bk]')).toBe('<b>(blue) <bk>(black)');
    // An unknown key stays literal.
    expect(parse('[x]no[/x]')).toBe('[x]no[/x]');
  });

  it('nests and unwinds innermost first', () => {
    expect(parse('**bold _und_ more**')).toBe('<bold>(bold <underline>(und) more)');
    expect(parse('[r]red **bold**[/r]')).toBe('<r>(red <bold>(bold))');
    // Crossing spans: the outer closer does not match the innermost span, so
    // it stays literal and the unclosed outer span is put back as text.
    expect(parse('**a __b** c__')).toBe('**a <italic>(b** c)');
  });

  it('lets spans cross line breaks', () => {
    expect(parse('**one\ntwo**')).toBe('<bold>(one\ntwo)');
  });

  it('parses nothing inside mono and trims one edge newline', () => {
    expect(parse('```**not bold** _x_```')).toBe('`**not bold** _x_`');
    expect(parse('```\nline1\nline2\n```')).toBe('`line1\nline2`');
  });

  it('opens a span only when its closer exists later', () => {
    expect(parse('**unclosed')).toBe('**unclosed');
    expect(parse('_unclosed')).toBe('_unclosed');
    expect(parse('~~unclosed')).toBe('~~unclosed');
    expect(parse('```unclosed')).toBe('```unclosed');
    expect(parse('[r]unclosed')).toBe('[r]unclosed');
    expect(parse('closer only**')).toBe('closer only**');
  });

  it('puts back a span whose closer only sat inside mono', () => {
    expect(parse('**a ```x**```')).toBe('**a `x**`');
  });

  describe('false-positive guards', () => {
    it('leaves snake_case and identifiers alone', () => {
      expect(parse('use snake_case_name here')).toBe('use snake_case_name here');
      expect(parse('MAX_RETRY_COUNT and my_var_')).toBe('MAX_RETRY_COUNT and my_var_');
    });

    it('leaves Python dunder names in code context alone', () => {
      expect(parse('def __init__(self):')).toBe('def __init__(self):');
      expect(parse('self.__init__ and obj.__dict__')).toBe('self.__init__ and obj.__dict__');
      expect(parse('edit __init__.py now')).toBe('edit __init__.py now');
    });

    it('leaves Cyrillic words with underscores alone', () => {
      expect(parse('привет_мир_тест')).toBe('привет_мир_тест');
      expect(parse('слово _подчёркнуто_ тут')).toBe('слово <underline>(подчёркнуто) тут');
    });

    it('leaves ASCII art alone', () => {
      expect(parse(' ___\n|___|')).toBe(' ___\n|___|');
      expect(parse('~~~~~~~~~~')).toBe('~~~~~~~~~~');
      expect(parse('********')).toBe('********');
      expect(parse('__________')).toBe('__________');
      expect(parse('(*_*) ** ** _ _')).toBe('(*_*) ** ** _ _');
    });

    it('needs text right inside the markers', () => {
      expect(parse('a ** b ** c')).toBe('a ** b ** c');
      expect(parse('2 ~~ 3 ~~ 4')).toBe('2 ~~ 3 ~~ 4');
    });
  });

  it('keeps protected ranges whole and never parses inside them', () => {
    const url = 'https://x.nl/a__b__c';
    const text = `see ${url} ok`;
    const start = text.indexOf(url);
    expect(parse(text, [[start, start + url.length]])).toBe('see {0} ok');
    // A span may wrap a protected range.
    const wrapped = `**${url}**`;
    expect(parse(wrapped, [[2, 2 + url.length]])).toBe('<bold>({0})');
  });

  it('reports whether anything was formatted', () => {
    expect(hasMarkup(parseChatMarkup('plain text'))).toBe(false);
    expect(hasMarkup(parseChatMarkup('snake_case'))).toBe(false);
    expect(hasMarkup(parseChatMarkup('a **b**'))).toBe(true);
    expect(hasMarkup(parseChatMarkup('```x```'))).toBe(true);
  });
});

describe('stripChatMarkup', () => {
  it('drops markers and keeps the text', () => {
    expect(stripChatMarkup('**bold** __it__ _u_ ~~s~~ ```m``` [r]red[/r]')).toBe(
      'bold it u s m red'
    );
    expect(stripChatMarkup('snake_case **unclosed')).toBe('snake_case **unclosed');
  });

  it('copies protected ranges unchanged', () => {
    const text = '**https://x.nl/a__b__c**';
    expect(stripChatMarkup(text, [[2, text.length - 2]])).toBe('https://x.nl/a__b__c');
  });
});

describe('plainMessageText', () => {
  it('strips markers but leaves URLs and mentions alone', () => {
    expect(plainMessageText('**hi** @[Bob_x_y] see https://x.nl/a__b__c _now_')).toBe(
      'hi @[Bob_x_y] see https://x.nl/a__b__c now'
    );
  });

  it('reduces a quote reply to its reply text', () => {
    expect(plainMessageText('@[Alice] >Hello...\n**thanks**')).toBe('thanks');
  });
});

describe('parseQuoteReply', () => {
  it('splits a quote reply', () => {
    expect(parseQuoteReply('@[Alice] >Hello there...\nHi back')).toEqual({
      name: 'Alice',
      fragment: 'Hello there...',
      body: 'Hi back',
    });
  });

  it('rejects text that is not a quote reply', () => {
    expect(parseQuoteReply('@[Alice] hello')).toBeNull();
    expect(parseQuoteReply('@[Alice] >only a quote')).toBeNull();
    expect(parseQuoteReply('@[Alice] >\nbody')).toBeNull();
    expect(parseQuoteReply('hi @[Alice] >x\nbody')).toBeNull();
  });
});

describe('findQuotedMessage', () => {
  const quote = parseQuoteReply('@[Alice] >Hello there...\nreply')!;
  const reply = { id: 10, time: 100 };

  it('picks the newest message from that sender before the reply', () => {
    const found = findQuotedMessage(quote, reply, [
      { id: 1, sender: 'Alice', text: 'Hello there friend', time: 50 },
      { id: 2, sender: 'Alice', text: 'Hello there again', time: 80 },
      { id: 3, sender: 'Bob', text: 'Hello there bob', time: 90 },
      { id: 4, sender: 'Alice', text: 'Hello there later', time: 120 },
    ]);
    expect(found?.id).toBe(2);
  });

  it('ignores markup and case when comparing', () => {
    const found = findQuotedMessage(quote, reply, [
      { id: 1, sender: 'Alice', text: '**HELLO** there, all', time: 50 },
    ]);
    expect(found?.id).toBe(1);
  });

  it('compares a quoted quote reply by its own reply text', () => {
    const found = findQuotedMessage(quote, reply, [
      { id: 1, sender: 'Alice', text: '@[Bob] >hey\nHello there Bob', time: 50 },
    ]);
    expect(found?.id).toBe(1);
  });

  it('returns null when nothing matches', () => {
    expect(
      findQuotedMessage(quote, reply, [
        { id: 1, sender: 'Alice', text: 'Something else', time: 50 },
        { id: 2, sender: 'alice', text: 'Hello there', time: 60 },
      ])
    ).toBeNull();
  });
});

describe('older RTFM-EV quote form', () => {
  it('parses "@[Name]\\n>fragment..\\n" and matches past its ".."', () => {
    const quote = parseQuoteReply('@[Alice]\n>instelling..\nja');
    expect(quote).toEqual({ name: 'Alice', fragment: 'instelling..', body: 'ja' });
    const found = findQuotedMessage(quote!, { id: 9, time: 100 }, [
      { id: 1, sender: 'Alice', text: 'instellingen - standaard', time: 50 },
    ]);
    expect(found?.id).toBe(1);
    expect(plainMessageText('@[Alice]\n>instelling..\nja')).toBe('ja');
  });
});

describe('quoteSourceText', () => {
  it('drops leading mentions and quote lines and collapses whitespace', () => {
    expect(quoteSourceText('@[Bob] >hey\n  @[Carol]  Hello\n\nthere  ')).toBe('Hello there');
    expect(quoteSourceText('@bob hi all')).toBe('hi all');
    expect(quoteSourceText('**bold** stays')).toBe('**bold** stays');
  });
});

describe('findQuotedMessage with a fragment cut through markup', () => {
  it('matches the message as sent when the cut split a marker pair', () => {
    const quote = parseQuoteReply('@[Alice] >**bold te...\nok')!;
    const found = findQuotedMessage(quote, { id: 9, time: 100 }, [
      { id: 1, sender: 'Alice', text: '**bold text** here', time: 50 },
    ]);
    expect(found?.id).toBe(1);
  });

  it('skips a mention the quoted message starts with', () => {
    const quote = parseQuoteReply('@[Alice] >goede avon...\nok')!;
    const found = findQuotedMessage(quote, { id: 9, time: 100 }, [
      { id: 1, sender: 'Alice', text: '@[512 A] goede avond', time: 50 },
    ]);
    expect(found?.id).toBe(1);
  });
});

describe('resolveReplyQuote', () => {
  const reply = { id: 10, time: 100 };
  const candidates = [
    { id: 1, sender: 'Bob', text: 'first thing', time: 40 },
    { id: 2, sender: 'Bob', text: 'first thing again', time: 60 },
  ];

  it('prefers the exact anchor over the fragment match', () => {
    const got = resolveReplyQuote('@[Bob] >first thing...\nyes', reply, candidates, {
      id: 1,
      text: 'first thing',
      sender: 'Bob',
    });
    expect(got).toMatchObject({ name: 'Bob', text: 'first thing', found: true, jumpId: 1 });
    expect(got?.body).toBe('yes');
    // Without the anchor the newest match wins instead.
    const fuzzy = resolveReplyQuote('@[Bob] >first thing...\nyes', reply, candidates, null);
    expect(fuzzy?.jumpId).toBe(2);
  });

  it('takes an MCMP reply (mention, no quote line) from the anchor text when not loaded', () => {
    const got = resolveReplyQuote('@[Carol] hoi', reply, candidates, {
      id: 77,
      text: 'older message',
      sender: 'Carol',
    });
    expect(got).toEqual({
      name: 'Carol',
      text: 'older message',
      found: true,
      jumpId: 77,
      body: 'hoi',
    });
  });

  it('shows a dangling anchor as not found', () => {
    const got = resolveReplyQuote('@[Carol] hoi', reply, candidates, {
      id: 77,
      text: null,
      sender: null,
    });
    expect(got).toEqual({ name: 'Carol', text: '', found: false, jumpId: null, body: 'hoi' });
  });

  it('is null for a message that is no reply', () => {
    expect(resolveReplyQuote('just text', reply, candidates, null)).toBeNull();
    expect(resolveReplyQuote('@[Bob] hi', reply, candidates, null)).toBeNull();
  });
});
