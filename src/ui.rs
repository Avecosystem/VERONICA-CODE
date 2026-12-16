//! UI rendering with ratatui

use anyhow::Result;
use ratatui::{
    layout::{Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span, Text},
    widgets::{
        Block, Borders, Clear, Gauge, List, ListItem, ListState, Paragraph, ScrollbarState, Tabs,
        Wrap,
    },
    Frame,
};
use std::time::{Duration, Instant};
use unicode_width::UnicodeWidthStr;

use crate::config::Config;
use crate::state::{AgentState, AgentStatus, AppState, MessageRole};

pub struct Ui {
    // Input
    input_buffer: String,
    cursor_position: usize,
    /// When true the buffer holds a credential: it is rendered as bullets and
    /// never echoed back into the chat.
    secret_mode: bool,

    // Scrolling
    /// Position of the chat list. The selected entry is the one the view is
    /// centred on, and the list scrolls to keep it visible.
    chat_list_state: ListState,
    /// Whether the view follows the newest message. It stops following when
    /// the user scrolls up and starts again when they scroll back down.
    chat_follow: bool,
    chat_item_count: usize,
    chat_viewport_height: usize,
    chat_scroll_state: ScrollbarState,

    // Animation
    spinner_frame: usize,
    last_tick: Instant,

    // Tabs
    active_tab: usize,
    tabs: Vec<String>,

    // Theme
    theme: Theme,
}

#[derive(Clone)]
struct Theme {
    fg: Color,
    accent: Color,
    border: Color,
    success: Color,
    warning: Color,
    error: Color,
    muted: Color,
    surface: Color,
    surface_alt: Color,
}

impl Theme {
    fn tokyo_night() -> Self {
        Self {
            fg: Color::Rgb(0xc0, 0xca, 0xf5),
            accent: Color::Rgb(0x7a, 0xa2, 0xf7),
            border: Color::Rgb(0x41, 0x48, 0x68),
            success: Color::Rgb(0x9e, 0xce, 0x6a),
            warning: Color::Rgb(0xe0, 0xaf, 0x68),
            error: Color::Rgb(0xf7, 0x76, 0x8e),
            muted: Color::Rgb(0x56, 0x5f, 0x89),
            surface: Color::Rgb(0x24, 0x28, 0x3b),
            surface_alt: Color::Rgb(0x1f, 0x23, 0x35),
        }
    }

    fn dark() -> Self {
        Self {
            fg: Color::White,
            accent: Color::Cyan,
            border: Color::DarkGray,
            success: Color::Green,
            warning: Color::Yellow,
            error: Color::Red,
            muted: Color::Gray,
            surface: Color::Rgb(30, 30, 30),
            surface_alt: Color::Rgb(20, 20, 20),
        }
    }

    fn light() -> Self {
        Self {
            fg: Color::Black,
            accent: Color::Blue,
            border: Color::Gray,
            success: Color::Green,
            warning: Color::Rgb(180, 120, 0),
            error: Color::Red,
            muted: Color::DarkGray,
            surface: Color::Rgb(240, 240, 240),
            surface_alt: Color::Rgb(220, 220, 220),
        }
    }
}

impl Ui {
    pub fn new(config: &Config) -> Result<Self> {
        let theme = match config.ui.theme.as_str() {
            "tokyo-night" => Theme::tokyo_night(),
            "dark" => Theme::dark(),
            "light" => Theme::light(),
            _ => Theme::tokyo_night(),
        };

        Ok(Self {
            input_buffer: String::new(),
            cursor_position: 0,
            secret_mode: false,
            chat_list_state: ListState::default(),
            chat_follow: true,
            chat_item_count: 0,
            chat_viewport_height: 0,
            chat_scroll_state: ScrollbarState::default(),
            spinner_frame: 0,
            last_tick: Instant::now(),
            active_tab: 0,
            tabs: vec![
                "Chat".into(),
                "Agents".into(),
                "Execution".into(),
                "Files".into(),
            ],
            theme,
        })
    }

    pub fn render(&mut self, frame: &mut Frame, state: &mut AppState) {
        self.update_animations();

        let area = frame.area();

        // Main layout: Header | Body | Footer (Input)
        let main_chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Length(3), // Header
                Constraint::Min(10),   // Body (tabs content)
                Constraint::Length(3), // Footer/Input
            ])
            .split(area);

        self.render_header(frame, main_chunks[0], state);
        self.render_body(frame, main_chunks[1], state);
        self.render_input(frame, main_chunks[2], state);

        // Render error overlay if needed
        if let Some(error) = &state.error {
            self.render_error_overlay(frame, area, error);
        }
    }

    fn render_header(&self, frame: &mut Frame, area: Rect, state: &AppState) {
        let title = " Veronica Code ";
        let version = format!(" v{} ", env!("CARGO_PKG_VERSION"));

        let awaiting_approval = state
            .current_task
            .as_ref()
            .is_some_and(|task| task.awaiting_approval);
        let status = if state.is_processing {
            format!(" {} Processing...", self.spinner())
        } else if awaiting_approval {
            " ● Awaiting approval (A)".into()
        } else {
            " ● Ready".into()
        };

        let mut spans = vec![
            Span::styled(
                title,
                Style::default()
                    .fg(self.theme.accent)
                    .add_modifier(Modifier::BOLD),
            ),
            Span::styled(version, Style::default().fg(self.theme.muted)),
            Span::raw(" "),
            Span::styled(
                status,
                Style::default().fg(if state.is_processing {
                    self.theme.warning
                } else if awaiting_approval {
                    self.theme.accent
                } else {
                    self.theme.success
                }),
            ),
        ];

        // The provider, model, and destination host of the API credential stay
        // on screen at all times.
        if let Some(connection) = &state.connection {
            spans.push(Span::raw(" "));
            spans.push(Span::styled(
                connection.clone(),
                Style::default().fg(self.theme.muted),
            ));
        }

        let header = Paragraph::new(Line::from(spans)).block(
            Block::default()
                .borders(Borders::BOTTOM)
                .border_style(Style::default().fg(self.theme.border))
                .style(Style::default().bg(self.theme.surface)),
        );

        frame.render_widget(header, area);
    }

    fn render_body(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        // The tab widget draws a bottom border, so it needs two rows: one for
        // the titles and one for the border. With a single row the border
        // consumes the whole area and the titles never appear.
        const TAB_BAR_HEIGHT: u16 = 2;

        let tab_area = Rect {
            x: area.x,
            y: area.y,
            width: area.width,
            height: TAB_BAR_HEIGHT,
        };

        let content_area = Rect {
            x: area.x,
            y: area.y + TAB_BAR_HEIGHT,
            width: area.width,
            height: area.height.saturating_sub(TAB_BAR_HEIGHT),
        };

        // Render tabs
        let tabs = Tabs::new(self.tabs.iter().map(|t| t.as_str()).collect::<Vec<_>>())
            .block(
                Block::default()
                    .borders(Borders::BOTTOM)
                    .border_style(Style::default().fg(self.theme.border)),
            )
            .highlight_style(
                Style::default()
                    .fg(self.theme.accent)
                    .add_modifier(Modifier::BOLD),
            )
            .select(self.active_tab)
            .divider(" │ ");

        frame.render_widget(tabs, tab_area);

        // Render tab content
        match self.active_tab {
            0 => self.render_chat_tab(frame, content_area, state),
            1 => self.render_agents_tab(frame, content_area, state),
            2 => self.render_execution_tab(frame, content_area, state),
            3 => self.render_files_tab(frame, content_area, state),
            _ => {}
        }
    }

    fn render_chat_tab(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        let chunks = Layout::default()
            .direction(Direction::Horizontal)
            .constraints([
                Constraint::Percentage(70), // Chat
                Constraint::Percentage(30), // Agent activity stream
            ])
            .split(area);

        self.render_chat_panel(frame, chunks[0], state);
        self.render_agent_stream(frame, chunks[1], state);
    }

    fn render_chat_panel(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        let mut items = Vec::new();

        for msg in &state.message_history {
            let (prefix, style) = match msg.role {
                MessageRole::User => (
                    "You",
                    Style::default()
                        .fg(self.theme.accent)
                        .add_modifier(Modifier::BOLD),
                ),
                MessageRole::Assistant => (
                    "Assistant",
                    Style::default()
                        .fg(self.theme.success)
                        .add_modifier(Modifier::BOLD),
                ),
                MessageRole::System => ("System", Style::default().fg(self.theme.muted)),
                MessageRole::Tool => ("Tool", Style::default().fg(self.theme.warning)),
            };

            let agent_tag = msg
                .agent_type
                .map(|a| format!("[{}]", a.as_str()))
                .unwrap_or_default();

            let mut content = vec![Line::from(vec![
                Span::styled(format!("{} {}", prefix, agent_tag), style),
                Span::styled(
                    format!(" [{}]", msg.timestamp.format("%H:%M:%S")),
                    Style::default().fg(self.theme.muted),
                ),
            ])];
            // A message may span several lines (a model list, for example), so
            // each line gets its own row instead of being folded into one.
            for line in msg.content.lines() {
                content.push(Line::from(line.to_string()));
            }
            content.push(Line::from(""));

            items.push(ListItem::new(content).style(Style::default().fg(self.theme.fg)));
        }

        // Update scrollbar state
        let items_len = items.len();
        self.chat_item_count = items_len;
        self.chat_viewport_height = area.height as usize;
        self.chat_scroll_state = self.chat_scroll_state.content_length(items_len);

        // The newest message has to stay visible. A model listing or a help
        // text is taller than the panel, so without this the answer would be
        // rendered below the fold and the user would see nothing at all.
        if items_len > 0 {
            let selected = self.chat_list_state.selected();
            let out_of_range = selected.is_some_and(|selected| selected >= items_len);
            if self.chat_follow || out_of_range {
                self.chat_list_state.select(Some(items_len - 1));
            }
        }

        let list = List::new(items)
            .block(
                Block::default()
                    .title(" Chat ")
                    .borders(Borders::ALL)
                    .border_style(Style::default().fg(self.theme.border))
                    .style(Style::default().bg(self.theme.surface)),
            )
            .style(Style::default().fg(self.theme.fg))
            // The selected entry is the one the view follows, not a choice the
            // user made, so it is not highlighted.
            .highlight_style(Style::default().fg(self.theme.fg).bg(self.theme.surface))
            .scroll_padding(1);

        frame.render_stateful_widget(list, area, &mut self.chat_list_state);
    }

    /// Scrolls the chat history up by a page and stops following new messages.
    fn scroll_chat_up(&mut self) {
        let Some(selected) = self.chat_list_state.selected() else {
            return;
        };
        let page = self.chat_viewport_height.saturating_sub(2).max(1);
        let target = selected.saturating_sub(page);
        self.chat_list_state.select(Some(target));
        self.chat_follow = false;
    }

    /// Scrolls the chat history down by a page, resuming the follow when the
    /// newest message is reached again.
    fn scroll_chat_down(&mut self) {
        let Some(selected) = self.chat_list_state.selected() else {
            return;
        };
        let page = self.chat_viewport_height.saturating_sub(2).max(1);
        let last = self.chat_item_count.saturating_sub(1);
        let target = selected.saturating_add(page).min(last);
        self.chat_list_state.select(Some(target));
        self.chat_follow = target >= last;
    }

    fn render_agent_stream(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        let mut items = Vec::new();

        for agent_state in &state.agent_states {
            let status_icon = match agent_state.status {
                AgentStatus::Idle => "○",
                AgentStatus::Thinking => "◐",
                AgentStatus::Working => "◑",
                AgentStatus::AwaitingApproval => "?",
                AgentStatus::Completed => "✓",
                AgentStatus::Failed(_) => "✗",
            };

            let status_color = match agent_state.status {
                AgentStatus::Idle => self.theme.muted,
                AgentStatus::Thinking | AgentStatus::Working => self.theme.warning,
                AgentStatus::AwaitingApproval => self.theme.accent,
                AgentStatus::Completed => self.theme.success,
                AgentStatus::Failed(_) => self.theme.error,
            };

            let duration = agent_state
                .duration_ms()
                .map(|ms| format!(" ({}ms)", ms))
                .unwrap_or_default();

            let tokens = if agent_state.tokens_used > 0 {
                format!(" • {} tok", agent_state.tokens_used)
            } else {
                String::new()
            };

            items.push(ListItem::new(Line::from(vec![
                Span::styled(status_icon, Style::default().fg(status_color)),
                Span::raw(" "),
                Span::styled(
                    agent_state.agent_type.as_str(),
                    Style::default()
                        .fg(self.theme.fg)
                        .add_modifier(Modifier::BOLD),
                ),
                Span::styled(duration, Style::default().fg(self.theme.muted)),
                Span::styled(tokens, Style::default().fg(self.theme.muted)),
            ])));

            // Show input/output preview
            if let Some(input) = &agent_state.input {
                let preview = input.chars().take(60).collect::<String>();
                items.push(ListItem::new(Line::from(vec![
                    Span::raw("  ↳ "),
                    Span::styled(preview, Style::default().fg(self.theme.muted)),
                ])));
            }
            if let Some(output) = &agent_state.output {
                let preview = output.chars().take(60).collect::<String>();
                items.push(ListItem::new(Line::from(vec![
                    Span::raw("  ↳ "),
                    Span::styled(preview, Style::default().fg(self.theme.success)),
                ])));
            }
            if let Some(error) = &agent_state.error {
                let preview = error.chars().take(60).collect::<String>();
                items.push(ListItem::new(Line::from(vec![
                    Span::raw("  ✗ "),
                    Span::styled(preview, Style::default().fg(self.theme.error)),
                ])));
            }
        }

        let list = List::new(items)
            .block(
                Block::default()
                    .title(" Agent Activity ")
                    .borders(Borders::ALL)
                    .border_style(Style::default().fg(self.theme.border))
                    .style(Style::default().bg(self.theme.surface)),
            )
            .style(Style::default().fg(self.theme.fg));

        frame.render_widget(list, area);
    }

    fn render_agents_tab(&self, frame: &mut Frame, area: Rect, state: &AppState) {
        // Detailed agent view with progress bars
        let chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Length(6), // Planner
                Constraint::Length(6), // Coder
                Constraint::Length(6), // Reviewer
                Constraint::Length(6), // Executor
                Constraint::Min(0),    // Extra
            ])
            .split(area);

        for (i, agent_state) in state.agent_states.iter().enumerate() {
            if i >= chunks.len() - 1 {
                break;
            }
            self.render_agent_detail(frame, chunks[i], agent_state);
        }
    }

    fn render_agent_detail(&self, frame: &mut Frame, area: Rect, agent: &AgentState) {
        let progress = match agent.status {
            AgentStatus::Idle => 0,
            AgentStatus::Thinking => 25,
            AgentStatus::Working => 50,
            AgentStatus::AwaitingApproval => 75,
            AgentStatus::Completed => 100,
            AgentStatus::Failed(_) => 100,
        };

        let label = format!(" {} {}", agent.agent_type.as_str(), agent.status.label());

        let gauge = Gauge::default()
            .block(
                Block::default()
                    .borders(Borders::ALL)
                    .border_style(Style::default().fg(self.theme.border)),
            )
            .gauge_style(Style::default().fg(self.theme.accent))
            .label(label)
            .ratio(progress as f64 / 100.0);

        frame.render_widget(gauge, area)
    }

    fn render_execution_tab(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        if let Some(task) = &state.current_task {
            if !task.execution_results.is_empty() {
                let mut items = Vec::new();

                for exec in &task.execution_results {
                    items.push(ListItem::new(Line::from(vec![
                        Span::styled("Command: ", Style::default().fg(self.theme.muted)),
                        Span::styled(&exec.command, Style::default().fg(self.theme.fg)),
                    ])));

                    items.push(ListItem::new(Line::from(vec![
                        Span::styled("Description: ", Style::default().fg(self.theme.muted)),
                        Span::styled(&exec.description, Style::default().fg(self.theme.fg)),
                    ])));

                    items.push(ListItem::new(Line::from(vec![
                        Span::styled("Status: ", Style::default().fg(self.theme.muted)),
                        Span::styled(
                            if exec.success { "SUCCESS" } else { "FAILED" },
                            Style::default()
                                .fg(if exec.success {
                                    self.theme.success
                                } else {
                                    self.theme.error
                                })
                                .add_modifier(Modifier::BOLD),
                        ),
                    ])));

                    items.push(ListItem::new(Line::from(vec![
                        Span::styled("Exit Code: ", Style::default().fg(self.theme.muted)),
                        Span::raw(exec.exit_code.to_string()),
                    ])));

                    items.push(ListItem::new(Line::from(vec![
                        Span::styled("Duration: ", Style::default().fg(self.theme.muted)),
                        Span::raw(format!("{}ms", exec.duration_ms)),
                    ])));

                    items.push(ListItem::new(Line::from("")));
                    items.push(ListItem::new(Line::from(Span::styled(
                        "STDOUT:",
                        Style::default()
                            .fg(self.theme.accent)
                            .add_modifier(Modifier::BOLD),
                    ))));

                    for line in exec.stdout.lines() {
                        items.push(ListItem::new(Line::from(Span::styled(
                            line,
                            Style::default().fg(self.theme.fg),
                        ))));
                    }

                    if !exec.stderr.is_empty() {
                        items.push(ListItem::new(Line::from("")));
                        items.push(ListItem::new(Line::from(Span::styled(
                            "STDERR:",
                            Style::default()
                                .fg(self.theme.error)
                                .add_modifier(Modifier::BOLD),
                        ))));

                        for line in exec.stderr.lines() {
                            items.push(ListItem::new(Line::from(Span::styled(
                                line,
                                Style::default().fg(self.theme.error),
                            ))));
                        }
                    }

                    items.push(ListItem::new(Line::from("")));
                    items.push(ListItem::new(Line::from("---")));
                }

                let list = List::new(items)
                    .block(
                        Block::default()
                            .title(" Execution Results ")
                            .borders(Borders::ALL)
                            .border_style(Style::default().fg(self.theme.border))
                            .style(Style::default().bg(self.theme.surface)),
                    )
                    .style(Style::default().fg(self.theme.fg));

                frame.render_widget(list, area);
            } else {
                let msg = Paragraph::new("No execution results yet...")
                    .block(
                        Block::default()
                            .title(" Execution ")
                            .borders(Borders::ALL)
                            .border_style(Style::default().fg(self.theme.border)),
                    )
                    .style(Style::default().fg(self.theme.muted));
                frame.render_widget(msg, area);
            }
        }
    }

    fn render_files_tab(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        if let Some(task) = &state.current_task {
            let mut items = Vec::new();

            // Show relevant files
            for file in &task.relevant_files {
                let path_str = file.path.to_string_lossy().to_string();
                items.push(ListItem::new(Line::from(vec![
                    Span::styled("📄 ", Style::default().fg(self.theme.accent)),
                    Span::styled(path_str, Style::default().fg(self.theme.fg)),
                    Span::raw(format!(" ({} chars)", file.content.len())),
                ])));
            }

            // Show code changes
            if !task.code_changes.is_empty() {
                items.push(ListItem::new(Line::from("")));
                items.push(ListItem::new(Line::from(Span::styled(
                    "Changes:",
                    Style::default()
                        .fg(self.theme.warning)
                        .add_modifier(Modifier::BOLD),
                ))));

                for change in &task.code_changes {
                    let icon = match change.change_type {
                        crate::state::ChangeType::Create => "➕",
                        crate::state::ChangeType::Modify => "✏️",
                        crate::state::ChangeType::Delete => "🗑️",
                    };

                    let path_str = change.file_path.to_string_lossy().to_string();
                    items.push(ListItem::new(Line::from(vec![
                        Span::styled(format!("{} ", icon), Style::default().fg(self.theme.accent)),
                        Span::styled(path_str, Style::default().fg(self.theme.fg)),
                        Span::raw(format!(" - {}", change.description)),
                    ])));
                }
            }

            let list = List::new(items)
                .block(
                    Block::default()
                        .title(" Files ")
                        .borders(Borders::ALL)
                        .border_style(Style::default().fg(self.theme.border))
                        .style(Style::default().bg(self.theme.surface)),
                )
                .style(Style::default().fg(self.theme.fg));

            frame.render_widget(list, area);
        } else {
            let msg = Paragraph::new("No active task")
                .block(
                    Block::default()
                        .title(" Files ")
                        .borders(Borders::ALL)
                        .border_style(Style::default().fg(self.theme.border)),
                )
                .style(Style::default().fg(self.theme.muted));
            frame.render_widget(msg, area);
        }
    }

    fn render_input(&mut self, frame: &mut Frame, area: Rect, state: &AppState) {
        let awaiting_approval = state
            .current_task
            .as_ref()
            .is_some_and(|task| task.awaiting_approval);
        let placeholder = if self.secret_mode {
            "Paste your API key — input is hidden. Enter to save, Esc to cancel."
        } else if state.is_processing {
            "Processing... (Esc to cancel)"
        } else if awaiting_approval {
            "Approval required — press A to apply, /approve or /discard"
        } else {
            "Type your request or /command... (Enter to send, Ctrl+C to quit)"
        };

        let input_text = if self.input_buffer.is_empty() {
            vec![Line::from(Span::styled(
                placeholder,
                Style::default().fg(self.theme.muted),
            ))]
        } else if self.secret_mode {
            // The credential is shown as one bullet per character; the real
            // value never reaches the screen or the scrollback.
            let bullets = "•".repeat(self.input_buffer.chars().count());
            vec![Line::from(Span::styled(
                bullets,
                Style::default().fg(self.theme.muted),
            ))]
        } else {
            vec![Line::from(self.input_buffer.as_str())]
        };

        let border_color = if state.is_processing {
            self.theme.warning
        } else if awaiting_approval {
            self.theme.accent
        } else {
            self.theme.border
        };
        let title = if self.secret_mode {
            " API key "
        } else if awaiting_approval {
            " Approval required "
        } else {
            " Input "
        };

        let input = Paragraph::new(Text::from(input_text))
            .block(
                Block::default()
                    .title(title)
                    .borders(Borders::ALL)
                    .border_style(Style::default().fg(border_color))
                    // A slightly different surface separates the input from the
                    // conversation above it.
                    .style(Style::default().bg(self.theme.surface_alt)),
            )
            .style(Style::default().fg(self.theme.fg))
            .wrap(Wrap { trim: false });

        frame.render_widget(input, area);

        if !self.input_buffer.is_empty() && !state.is_processing {
            // In secret mode the cursor sits after the bullets, not after the
            // real (hidden) text width.
            let cursor_x = if self.secret_mode {
                self.input_buffer.chars().count()
            } else {
                self.cursor_position.min(self.input_buffer.width())
            };
            frame.set_cursor_position((
                area.x + 1 + cursor_x.min(area.width.saturating_sub(2) as usize) as u16,
                area.y + 1,
            ));
        }
    }

    fn render_error_overlay(&self, frame: &mut Frame, area: Rect, error: &str) {
        let overlay_area = Rect {
            x: area.x + area.width / 4,
            y: area.y + area.height / 3,
            width: area.width / 2,
            height: area.height / 3,
        };

        frame.render_widget(Clear, overlay_area);

        let error_widget = Paragraph::new(Text::from(vec![
            Line::from(Span::styled(
                "Error",
                Style::default()
                    .fg(self.theme.error)
                    .add_modifier(Modifier::BOLD),
            )),
            Line::from(""),
            Line::from(Span::styled(error, Style::default().fg(self.theme.fg))),
            Line::from(""),
            Line::from(Span::styled(
                "Press any key to dismiss",
                Style::default().fg(self.theme.muted),
            )),
        ]))
        .block(
            Block::default()
                .title(" Error ")
                .borders(Borders::ALL)
                .border_style(Style::default().fg(self.theme.error))
                .style(Style::default().bg(self.theme.surface)),
        )
        .wrap(Wrap { trim: true });

        frame.render_widget(error_widget, overlay_area);
    }

    // Input handling
    pub fn handle_key(&mut self, key: crossterm::event::KeyEvent) {
        use crossterm::event::{KeyCode, KeyModifiers};

        match (key.modifiers, key.code) {
            (_, KeyCode::Tab) => {
                self.active_tab = (self.active_tab + 1) % self.tabs.len();
            }
            (_, KeyCode::BackTab) => {
                self.active_tab = (self.active_tab + self.tabs.len() - 1) % self.tabs.len();
            }
            (KeyModifiers::CONTROL, KeyCode::Char('a')) => {
                self.cursor_position = 0;
            }
            (KeyModifiers::CONTROL, KeyCode::Char('e')) => {
                self.cursor_position = self.input_buffer.len();
            }
            (KeyModifiers::CONTROL, KeyCode::Char('k')) => {
                self.input_buffer.truncate(self.cursor_position);
            }
            (KeyModifiers::CONTROL, KeyCode::Char('u')) => {
                self.input_buffer.drain(..self.cursor_position);
                self.cursor_position = 0;
            }
            (KeyModifiers::CONTROL, KeyCode::Left) => {
                self.cursor_position = self.previous_word_boundary();
            }
            (KeyModifiers::CONTROL, KeyCode::Right) => {
                self.cursor_position = self.next_word_boundary();
            }
            (KeyModifiers::NONE, KeyCode::Char(character))
            | (KeyModifiers::SHIFT, KeyCode::Char(character)) => {
                self.input_buffer.insert(self.cursor_position, character);
                self.cursor_position += character.len_utf8();
            }
            (_, KeyCode::Backspace) => {
                if self.cursor_position > 0 {
                    let previous = self.previous_boundary();
                    self.input_buffer.remove(previous);
                    self.cursor_position = previous;
                }
            }
            (_, KeyCode::Delete) => {
                if self.cursor_position < self.input_buffer.len() {
                    self.input_buffer.remove(self.cursor_position);
                }
            }
            (_, KeyCode::Left) => {
                self.cursor_position = self.previous_boundary();
            }
            (_, KeyCode::Right) => {
                self.cursor_position = self.next_boundary();
            }
            (_, KeyCode::Home) => {
                self.cursor_position = 0;
            }
            (_, KeyCode::End) => {
                self.cursor_position = self.input_buffer.len();
            }
            (_, KeyCode::PageUp) => {
                self.scroll_chat_up();
            }
            (_, KeyCode::PageDown) => {
                self.scroll_chat_down();
            }
            _ => {}
        }
    }

    fn previous_boundary(&self) -> usize {
        let mut position = self.cursor_position.min(self.input_buffer.len());
        while position > 0 {
            position -= 1;
            if self.input_buffer.is_char_boundary(position) {
                return position;
            }
        }
        0
    }

    fn next_boundary(&self) -> usize {
        let mut position = self.cursor_position.min(self.input_buffer.len());
        while position < self.input_buffer.len() {
            position += 1;
            if self.input_buffer.is_char_boundary(position) {
                return position;
            }
        }
        self.input_buffer.len()
    }

    fn previous_word_boundary(&self) -> usize {
        let mut position = self.previous_boundary();
        while position > 0
            && self.input_buffer[..position]
                .chars()
                .next_back()
                .is_some_and(char::is_whitespace)
        {
            position = self.previous_boundary_from(position);
        }
        while position > 0
            && self.input_buffer[..position]
                .chars()
                .next_back()
                .is_some_and(|character| !character.is_whitespace())
        {
            position = self.previous_boundary_from(position);
        }
        position
    }

    fn next_word_boundary(&self) -> usize {
        let mut position = self.cursor_position.min(self.input_buffer.len());
        while position < self.input_buffer.len()
            && self.input_buffer[position..]
                .chars()
                .next()
                .is_some_and(char::is_whitespace)
        {
            position = self.next_boundary_from(position);
        }
        while position < self.input_buffer.len()
            && self.input_buffer[position..]
                .chars()
                .next()
                .is_some_and(|character| !character.is_whitespace())
        {
            position = self.next_boundary_from(position);
        }
        position
    }

    fn previous_boundary_from(&self, mut position: usize) -> usize {
        while position > 0 {
            position -= 1;
            if self.input_buffer.is_char_boundary(position) {
                return position;
            }
        }
        0
    }

    fn next_boundary_from(&self, mut position: usize) -> usize {
        while position < self.input_buffer.len() {
            position += 1;
            if self.input_buffer.is_char_boundary(position) {
                return position;
            }
        }
        self.input_buffer.len()
    }

    pub fn handle_mouse(&mut self, _mouse: crossterm::event::MouseEvent) {
        // TODO: Handle mouse events for scrolling, tab switching
    }

    pub fn take_input(&mut self) -> Option<String> {
        if self.input_buffer.is_empty() {
            None
        } else {
            let input = self.input_buffer.clone();
            self.input_buffer.clear();
            self.cursor_position = 0;
            Some(input)
        }
    }

    /// Whether the input line is empty — used to keep a bare `a` from being
    /// read as an approval while the user is typing.
    pub fn input_is_empty(&self) -> bool {
        self.input_buffer.is_empty()
    }

    /// Enters or leaves credential-entry mode. While active, typed characters
    /// accumulate in the buffer but render as bullets.
    pub fn set_secret_mode(&mut self, active: bool) {
        self.secret_mode = active;
        if !active {
            self.input_buffer.clear();
            self.cursor_position = 0;
        }
    }

    pub fn secret_mode(&self) -> bool {
        self.secret_mode
    }

    pub fn tick(&mut self) {
        self.last_tick = Instant::now();
    }

    fn update_animations(&mut self) {
        if self.last_tick.elapsed() > Duration::from_millis(100) {
            self.spinner_frame = (self.spinner_frame + 1) % 10;
            self.last_tick = Instant::now();
        }
    }

    fn spinner(&self) -> &'static str {
        const SPINNERS: &[&str] = &["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
        SPINNERS[self.spinner_frame % SPINNERS.len()]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::TaskContext;
    use ratatui::{backend::TestBackend, Terminal};
    use std::path::PathBuf;

    #[test]
    fn renders_ready_state() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        let mut state = AppState::default();

        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("ready state should render");
    }

    #[test]
    fn renders_approval_state() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        let mut state = AppState::default();
        let mut task = TaskContext::new("change a file".into(), PathBuf::from("."), 3);
        task.awaiting_approval = true;
        state.current_task = Some(task);

        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("approval state should render");
    }

    #[test]
    fn renders_the_tab_bar_with_every_view() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        let mut state = AppState::default();

        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("tab bar should render");

        let buffer = terminal.backend().buffer();
        let row: String = (0..40)
            .map(|x| buffer[(x, 3)].symbol().to_string())
            .collect();
        assert!(
            row.contains("Chat")
                && row.contains("Agents")
                && row.contains("Execution")
                && row.contains("Files"),
            "the tab bar must show every view, got: {row:?}"
        );
    }

    #[test]
    fn tab_key_cycles_views() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let key = crossterm::event::KeyEvent::new(
            crossterm::event::KeyCode::Tab,
            crossterm::event::KeyModifiers::NONE,
        );

        ui.handle_key(key);
        assert_eq!(ui.active_tab, 1);
        ui.handle_key(key);
        assert_eq!(ui.active_tab, 2);
    }

    /// Reads the rendered screen as plain text.
    fn screen_text(terminal: &Terminal<TestBackend>) -> String {
        let buffer = terminal.backend().buffer();
        let mut text = String::new();
        for y in 0..buffer.area.height {
            for x in 0..buffer.area.width {
                text.push_str(buffer[(x, y)].symbol());
            }
            text.push('\n');
        }
        text
    }

    #[test]
    fn the_newest_message_stays_visible() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        let mut state = AppState::default();

        // More messages than the chat panel can show.
        for index in 0..40 {
            state.add_message(MessageRole::System, format!("message {index}"), None);
        }

        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("chat should render");

        let screen = screen_text(&terminal);
        assert!(
            screen.contains("message 39"),
            "the newest message must be visible, got: {screen:?}"
        );
        assert!(
            !screen.contains("message 0"),
            "the view must not stay pinned to the oldest message"
        );
    }

    #[test]
    fn scrolling_up_stops_the_view_from_following_new_messages() {
        let mut ui = Ui::new(&Config::default()).unwrap();
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        let mut state = AppState::default();

        for index in 0..40 {
            state.add_message(MessageRole::System, format!("message {index}"), None);
        }

        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("chat should render");

        let page_up = crossterm::event::KeyEvent::new(
            crossterm::event::KeyCode::PageUp,
            crossterm::event::KeyModifiers::NONE,
        );
        ui.handle_key(page_up);
        assert!(!ui.chat_follow, "scrolling up must stop the follow");

        // A new message arrives while the user reads the history.
        state.add_message(MessageRole::System, "a new message".into(), None);
        terminal
            .draw(|frame| ui.render(frame, &mut state))
            .expect("chat should render");

        let screen = screen_text(&terminal);
        assert!(
            !screen.contains("a new message"),
            "the view must stay where the user put it"
        );
    }
}
