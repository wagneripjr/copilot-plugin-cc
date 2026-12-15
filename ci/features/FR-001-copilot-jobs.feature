#status: Draft
@FR-001
Feature: FR-001 A Copilot review is a tracked job that can be read later, followed up and waited out
  Every review is a job whose record is kept outside the workspace and ends in one terminal state:
  succeeded, failed or cancelled. Its status and result can be read later, from a later Claude Code
  session too. A running job can be cancelled. A follow-up resumes the review's Copilot session as
  a job of its own. A foreground review that outlasts its bound hands back its job id and keeps
  running. That bound stays below 120 seconds, Claude Code's default Bash timeout, and the
  forwarding subagent waits a handed-back review out with the runtime's own status and result reads.

  Copilot is a stand-in in every scenario, as in the review feature: it replays the shape of a real
  run, records how it was started and does only what a scenario tells it to. A workspace is a git
  repository of its own with one uncommitted change. A finished review is one the caller requested
  through the plugin and whose engine finished. Every scenario states the runtime a short bound, so
  none waits the real one out. The scenarios run the forwarding subagent's reads as its definition
  names them and never start Claude Code; its live reply is proven at graduation.

  Rule: A background review is tracked from its start to its end

    # sdlc-scenario: A background review hands back its job id while the engine is still working
    Scenario: A background review hands back its job id while the engine is still working
      Given a workspace
      And the engine will keep working until it is released
      When a review in the background is requested
      Then the review handed back its job id while the engine was still working

    # sdlc-scenario: A background review reads running while its engine works
    Scenario: A background review reads running while its engine works
      Given a background review whose engine is still working
      When its status is read
      Then the status reads running

    # sdlc-scenario: A background review reads succeeded once its engine has finished
    Scenario: A background review reads succeeded once its engine has finished
      Given a background review whose engine has finished
      When its status is read
      Then the status reads succeeded

    # sdlc-scenario: A finished review's result reads the same from a later Claude Code session
    Scenario: A finished review's result reads the same from a later Claude Code session
      Given a background review whose engine has finished
      When its result is read from a later Claude Code session
      Then the result reads succeeded with the engine's final answer as its findings

    # sdlc-scenario: Cancelling a running review ends its engine
    Scenario: Cancelling a running review ends its engine
      Given a background review whose engine is still working
      When the review is cancelled
      Then the engine's process has ended

    # sdlc-scenario: A cancelled review reads cancelled once its engine has gone
    Scenario: A cancelled review reads cancelled once its engine has gone
      Given a background review whose engine is still working
      When the review is cancelled
      Then the review reads cancelled after its engine has gone

  Rule: Status and result with no job id read the workspace's own jobs

    # sdlc-scenario: Status with no job id lists the workspace's jobs, newest first
    Scenario: Status with no job id lists the workspace's jobs, newest first
      Given a workspace with three finished reviews
      And another workspace with a newer finished review of its own
      When status is read in the workspace with no job id
      Then it lists the workspace's three reviews, newest first, and no other job

    # sdlc-scenario: Result with no job id shows the workspace's newest review
    Scenario: Result with no job id shows the workspace's newest review
      Given a workspace with three finished reviews
      And another workspace with a newer finished review of its own
      When result is read in the workspace with no job id
      Then it shows the newest review's result

  Rule: A follow-up resumes the review's Copilot session as a job of its own

    # sdlc-scenario: A follow-up continues the Copilot session it names
    Scenario: A follow-up continues the Copilot session it names
      Given a finished review
      When a follow-up on that review's Copilot session is requested
      Then the engine was asked to resume that Copilot session

    # sdlc-scenario: A follow-up is a job of its own, and the review still reads as it did
    Scenario: A follow-up is a job of its own, and the review still reads as it did
      Given a finished review
      When a follow-up on that review's Copilot session is requested
      Then the follow-up is a job of its own, and the review still reads as it did

    # sdlc-scenario: A follow-up reports what its own run spent, not the session's running total
    Scenario: A follow-up reports what its own run spent, not the session's running total
      Given a finished review whose engine reported its credits and tokens
      And the engine will report the session's running totals for the follow-up
      When a follow-up on that review's Copilot session is requested
      Then the follow-up's credits and tokens are what its own run added to the session

    # sdlc-scenario: A follow-up whose session's earlier spend went unreported reports its own spend as unreported
    Scenario: A follow-up whose session's earlier spend went unreported reports its own spend as unreported
      Given a finished review whose engine wrote no usage file
      And the engine will report the session's running totals for the follow-up
      When a follow-up on that review's Copilot session is requested
      Then the follow-up's credits and tokens read as unreported

  Rule: A foreground review that outlasts its bound is handed back, and the bound stays below Claude Code's default Bash timeout

    # sdlc-scenario: A foreground review still running at the bound hands back its job id and keeps running
    Scenario: A foreground review still running at the bound hands back its job id and keeps running
      Given a workspace
      And the engine will keep working until it is released
      And the caller states a bound of 2 seconds
      When a review in the foreground is requested
      Then the review handed back its job id at the bound while the engine kept working

    # sdlc-scenario: With no bound stated, the runtime's bound is below Claude Code's 120-second Bash timeout
    Scenario: With no bound stated, the runtime's bound is below Claude Code's 120-second Bash timeout
      When the runtime is asked for its help
      Then it states the bound it applies when none is stated, below 120 seconds, Claude Code's default Bash timeout

  Rule: The forwarding subagent waits a handed-back review out with the runtime's own reads

    # sdlc-scenario: A foreground review handed back at the bound prints the line the forwarding subagent waits on
    Scenario: A foreground review handed back at the bound prints the line the forwarding subagent waits on
      Given a workspace
      And the engine will keep working until it is released
      And the caller states a bound of 2 seconds
      When a review in the foreground is requested
      Then the review's hand-back carries the still-running line the forwarding subagent waits on

    # sdlc-scenario: The status read the forwarding subagent is told to make reads the handed-back review running
    Scenario: The status read the forwarding subagent is told to make reads the handed-back review running
      Given a foreground review handed back at the bound whose engine is still working
      When the status read the forwarding subagent is told to make is made
      Then the status reads running

    # sdlc-scenario: The result read the forwarding subagent is told to make shows the finished review's findings
    Scenario: The result read the forwarding subagent is told to make shows the finished review's findings
      Given a foreground review handed back at the bound whose engine has since finished
      When the result read the forwarding subagent is told to make is made
      Then the result reads succeeded with the engine's final answer as its findings
