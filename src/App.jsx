import { useEffect, useMemo, useState } from 'react';

const API_BASE = 'http://0.0.0.0:8000';

const starterPrompts = [
  'Build a high-converting landing page prompt',
  'Create a product launch prompt with milestones',
  'Write an SEO blog strategy prompt',
  'Generate a user research interview prompt',
];

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatHistoryDate(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return formatTime(timestamp);
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function normalizeSessions(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.sessions)) return payload.sessions;
  return [];
}

function normalizeHistory(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.history)) return payload.history;
  if (Array.isArray(payload?.messages)) return payload.messages;
  return [];
}

function generateTitleFromText(text) {
  const trimmed = text.trim();
  if (!trimmed) return 'New chat';
  return trimmed.length > 42 ? `${trimmed.slice(0, 42)}...` : trimmed;
}

function cleanOption(option) {
  return String(option).replace(/^\(\s*\)\s*/, '').replace(/^\[\s*\]\s*/, '').trim();
}

function normalizeUiElements(rawElements) {
  if (!Array.isArray(rawElements)) return [];

  return rawElements
    .map((el, index) => {
      const type = String(el?.type || '').toLowerCase();
      if (!['radio', 'checkbox', 'text'].includes(type)) return null;

      const options = Array.isArray(el?.options) ? el.options.map(cleanOption).filter(Boolean) : [];

      return {
        id: el?.id || `${type}-${index}`,
        type,
        label: el?.label || el?.question || '',
        placeholder: el?.placeholder || 'Type your answer',
        options,
      };
    })
    .filter(Boolean);
}

function App() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 900);
  const [input, setInput] = useState('');
  const [chatItems, setChatItems] = useState([]);
  const [activeChatId, setActiveChatId] = useState('');
  const [uiElements, setUiElements] = useState([]);
  const [radioSelections, setRadioSelections] = useState({});
  const [checkboxSelections, setCheckboxSelections] = useState({});
  const [textSelections, setTextSelections] = useState({});
  const [isSending, setIsSending] = useState(false);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);
  const [errorText, setErrorText] = useState('');

  const activeChat = useMemo(
    () => chatItems.find((chat) => chat.id === activeChatId) || null,
    [chatItems, activeChatId]
  );

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 900) setIsSidebarOpen(true);
    };

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const loadSessions = async () => {
      setIsLoadingSessions(true);
      setErrorText('');

      try {
        const response = await fetch(`${API_BASE}/sessions`);
        if (!response.ok) throw new Error(`Failed to load sessions (${response.status})`);

        const payload = await response.json();
        const sessions = normalizeSessions(payload);

        const mapped = sessions.map((session, index) => ({
          id: session.session_id || session.id || `session-${index}`,
          title: session.title || 'Untitled chat',
          createdAt: Date.now() - index,
          messages: [],
          hasLoadedHistory: false,
        }));

        setChatItems(mapped);
        if (mapped.length) {
          setActiveChatId(mapped[0].id);
        } else {
          const newId = crypto.randomUUID();
          setChatItems([
            {
              id: newId,
              title: 'New chat',
              createdAt: Date.now(),
              messages: [],
              hasLoadedHistory: true,
            },
          ]);
          setActiveChatId(newId);
        }
      } catch (error) {
        setErrorText(error.message || 'Could not connect to backend');
        const fallbackId = crypto.randomUUID();
        setChatItems([
          {
            id: fallbackId,
            title: 'New chat',
            createdAt: Date.now(),
            messages: [],
            hasLoadedHistory: true,
          },
        ]);
        setActiveChatId(fallbackId);
      } finally {
        setIsLoadingSessions(false);
      }
    };

    loadSessions();
  }, []);

  useEffect(() => {
    const loadHistory = async () => {
      if (!activeChat || activeChat.hasLoadedHistory) return;

      try {
        const response = await fetch(`${API_BASE}/history/${activeChat.id}`);
        if (!response.ok) throw new Error(`Failed to load history (${response.status})`);

        const payload = await response.json();
        const historyRows = normalizeHistory(payload);

        const parsedMessages = historyRows
          .map((row, index) => {
            const userText = row.user_input || row.user || row.question || '';
            const assistantText = row.question_text || row.assistant || row.answer || row.response || '';

            const out = [];
            if (userText) {
              out.push({
                id: `${activeChat.id}-u-${index}`,
                role: 'user',
                content: String(userText),
                time: formatTime(Date.now()),
              });
            }
            if (assistantText) {
              out.push({
                id: `${activeChat.id}-a-${index}`,
                role: 'assistant',
                content: String(assistantText),
                time: formatTime(Date.now()),
              });
            }
            return out;
          })
          .flat();

        setChatItems((prev) =>
          prev.map((chat) =>
            chat.id === activeChat.id
              ? {
                ...chat,
                messages: parsedMessages,
                hasLoadedHistory: true,
              }
              : chat
          )
        );
      } catch {
        setChatItems((prev) =>
          prev.map((chat) =>
            chat.id === activeChat.id
              ? {
                ...chat,
                hasLoadedHistory: true,
              }
              : chat
          )
        );
      }
    };

    loadHistory();
  }, [activeChat]);

  const handleNewChat = () => {
    const newId = crypto.randomUUID();
    const newChat = {
      id: newId,
      title: 'New chat',
      createdAt: Date.now(),
      messages: [],
      hasLoadedHistory: true,
    };

    setChatItems((prev) => [newChat, ...prev]);
    setActiveChatId(newId);
    setUiElements([]);
    setRadioSelections({});
    setCheckboxSelections({});
    setTextSelections({});
    setInput('');
  };

  const pushMessagesToChat = (sessionId, nextMessages, userTextForTitle = '') => {
    setChatItems((prev) =>
      prev.map((chat) => {
        if (chat.id !== sessionId) return chat;

        const nextTitle =
          chat.title === 'New chat' && userTextForTitle
            ? generateTitleFromText(userTextForTitle)
            : chat.title;

        return {
          ...chat,
          title: nextTitle,
          createdAt: Date.now(),
          messages: [...chat.messages, ...nextMessages],
        };
      })
    );
  };

  const resetDynamicInputs = () => {
    setUiElements([]);
    setRadioSelections({});
    setCheckboxSelections({});
    setTextSelections({});
  };

  const submitMessage = async (messageText) => {
    const trimmed = messageText.trim();
    if (!trimmed || !activeChat || isSending) return;

    setIsSending(true);
    setErrorText('');
    resetDynamicInputs();

    const userMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed,
      time: formatTime(Date.now()),
    };

    pushMessagesToChat(activeChat.id, [userMessage], trimmed);
    setInput('');

    try {
      const response = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          session_id: activeChat.id,
          user_input: trimmed,
        }),
      });

      if (!response.ok) throw new Error(`Request failed (${response.status})`);

      const payload = await response.json();
      const assistantContent =
        payload.status === 'delivered' && payload.final_prompt
          ? `Final Prompt:\n\n${payload.final_prompt}`
          : payload.question_text || 'Received response from backend.';

      const assistantMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: assistantContent,
        time: formatTime(Date.now()),
      };

      pushMessagesToChat(activeChat.id, [assistantMessage]);

      const normalizedUi = normalizeUiElements(payload.ui_elements);
      setUiElements(normalizedUi);
    } catch (error) {
      const failMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Unable to reach backend: ${error.message || 'Unknown error'}`,
        time: formatTime(Date.now()),
      };
      pushMessagesToChat(activeChat.id, [failMessage]);
      setErrorText('Backend connection failed. Check API URL and CORS configuration.');
    } finally {
      setIsSending(false);
    }
  };

  const submitDynamicUi = () => {
    const parts = [];

    uiElements.forEach((el) => {
      if (el.type === 'radio' && radioSelections[el.id]) {
        parts.push(radioSelections[el.id]);
      }
      if (el.type === 'checkbox' && Array.isArray(checkboxSelections[el.id]) && checkboxSelections[el.id].length) {
        parts.push(checkboxSelections[el.id].join(', '));
      }
      if (el.type === 'text' && textSelections[el.id]?.trim()) {
        parts.push(textSelections[el.id].trim());
      }
    });

    if (!parts.length) return;
    submitMessage(parts.join(' | '));
  };

  const isDynamicSubmitDisabled = useMemo(() => {
    if (!uiElements.length || isSending) return true;

    return !uiElements.some((el) => {
      if (el.type === 'radio') return Boolean(radioSelections[el.id]);
      if (el.type === 'checkbox') return Array.isArray(checkboxSelections[el.id]) && checkboxSelections[el.id].length > 0;
      if (el.type === 'text') return Boolean(textSelections[el.id]?.trim());
      return false;
    });
  }, [uiElements, radioSelections, checkboxSelections, textSelections, isSending]);

  const handleSend = (event) => {
    event.preventDefault();
    submitMessage(input);
  };

  const handlePromptClick = (prompt) => {
    submitMessage(prompt);
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitMessage(input);
    }
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${isSidebarOpen ? 'open' : 'closed'}`}>
        <div className="sidebar-top">
          <button className="new-chat-btn" onClick={handleNewChat}>
            + New chat
          </button>
          <button
            className="collapse-btn"
            onClick={() => setIsSidebarOpen((open) => !open)}
            aria-label="Collapse sidebar"
          >
            {isSidebarOpen ? '⟨' : '⟩'}
          </button>
        </div>

        <div className="history-label">Chats</div>
        <ul className="history-list">
          {chatItems
            .slice()
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((chat) => (
              <li key={chat.id}>
                <button
                  className={`history-item ${chat.id === activeChat?.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveChatId(chat.id);
                    resetDynamicInputs();
                    if (window.innerWidth <= 900) setIsSidebarOpen(false);
                  }}
                >
                  <span className="history-title">{chat.title}</span>
                  <span className="history-time">{formatHistoryDate(chat.createdAt)}</span>
                </button>
              </li>
            ))}
        </ul>
      </aside>

      <main className="main-pane">
        <header className="topbar">
          <div className="topbar-left">
            {!isSidebarOpen && (
              <button className="menu-btn" onClick={() => setIsSidebarOpen(true)} aria-label="Open sidebar">
                ☰
              </button>
            )}
            <h1>ConversePro</h1>
          </div>
          <button className="ghost-btn" onClick={handleNewChat}>
            New chat
          </button>
        </header>

        <section className="chat-area">
          {isLoadingSessions ? (
            <div className="welcome-block">
              <h2>Loading chats...</h2>
            </div>
          ) : activeChat?.messages?.length ? (
            <div className="messages">
              {activeChat.messages.map((message) => (
                <article key={message.id} className={`message-row ${message.role}`}>
                  <div className="message-content">{message.content}</div>
                  <span className="message-time">{message.time}</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="welcome-block">
              <h2>What can I help with?</h2>
              <div className="prompt-grid">
                {starterPrompts.map((prompt) => (
                  <button key={prompt} className="prompt-card" onClick={() => handlePromptClick(prompt)}>
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <footer className="composer-wrap">
          {uiElements.length > 0 && (
            <div className="structured-inputs">
              {uiElements.map((el) => (
                <div key={el.id} className="structured-group">
                  <p>{el.label || `${el.type.charAt(0).toUpperCase()}${el.type.slice(1)} options`}</p>

                  {el.type === 'radio' && (
                    <div className="choice-list">
                      {el.options.map((option) => (
                        <label key={option} className="choice-item">
                          <input
                            type="radio"
                            name={el.id}
                            value={option}
                            checked={radioSelections[el.id] === option}
                            onChange={() => setRadioSelections((prev) => ({ ...prev, [el.id]: option }))}
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  {el.type === 'checkbox' && (
                    <div className="choice-list">
                      {el.options.map((option) => {
                        const values = checkboxSelections[el.id] || [];
                        const checked = values.includes(option);

                        return (
                          <label key={option} className="choice-item">
                            <input
                              type="checkbox"
                              value={option}
                              checked={checked}
                              onChange={(event) => {
                                setCheckboxSelections((prev) => {
                                  const current = prev[el.id] || [];
                                  const next = event.target.checked
                                    ? [...current, option]
                                    : current.filter((value) => value !== option);
                                  return { ...prev, [el.id]: next };
                                });
                              }}
                            />
                            <span>{option}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {el.type === 'text' && (
                    <textarea
                      className="structured-text"
                      rows={2}
                      placeholder={el.placeholder}
                      value={textSelections[el.id] || ''}
                      onChange={(event) => setTextSelections((prev) => ({ ...prev, [el.id]: event.target.value }))}
                    />
                  )}
                </div>
              ))}

              <button type="button" className="structured-submit" onClick={submitDynamicUi} disabled={isDynamicSubmitDisabled}>
                {isSending ? 'Sending...' : 'Submit Selection'}
              </button>
            </div>
          )}

          <form className="composer" onSubmit={handleSend}>
            <textarea
              rows={1}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Message ConversePro"
            />
            <button type="submit" className="send-btn" disabled={!input.trim() || isSending}>
              {isSending ? 'Sending...' : 'Send'}
            </button>
          </form>
          <p className="disclaimer">
            Connected to: <code>{API_BASE}</code>
          </p>
          {errorText && <p className="error-text">{errorText}</p>}
        </footer>
      </main>
    </div>
  );
}

export default App;
