#status: Draft
@FR-001
Feature: FR-001 A Copilot review is a tracked job that can be read later, followed up and waited out
  Every review is a job whose record is kept outside the workspace and ends in one terminal state:
  succeeded, failed or cancelled. Its status and result can be read later, from a later Claude Code
  session too. A running job can be cancelled. A follow-up resumes the review's Copilot session as
  a job of its own. A foreground review that outlasts a bound below the harness's 600-second cap on
  a tool call hands back its job id, and the forwarding subagent waits it out.

  Copilot is a stand-in in every scenario, as in the review feature: it replays the shape of a real
  run, records how it was started and does only what a scenario tells it to. A workspace is a git
  repository of its own with one uncommitted change. A finished review is one the caller requested
  through the plugin and whose engine finished.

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

  Rule: A foreground review that outlasts the bound is handed back and waited out

    # sdlc-scenario: A foreground review still running at the bound hands back its job id and keeps running
    Scenario: A foreground review still running at the bound hands back its job id and keeps running
      Given a workspace
      And the engine will keep working until it is released
      When a review in the foreground is requested
      Then the review handed back its job id and how to continue it while the engine kept working

  Rule: The forwarding subagent passes the runtime's output on unchanged

    # sdlc-scenario: The subagent's reply is the runtime's output, unchanged
    Scenario: The subagent's reply is the runtime's output, unchanged
      Given a workspace
      When the forwarding subagent is asked for a review of the uncommitted changes
      Then the subagent's reply is the runtime's output, unchanged

    # sdlc-scenario: The subagent waits out a foreground review that outlasted the bound and replies with its result
    Scenario: The subagent waits out a foreground review that outlasted the bound and replies with its result
      Given a workspace
      And the engine will keep working until the review has been handed back
      When the forwarding subagent is asked for a review of the uncommitted changes
      Then the subagent's reply is the review's result, carrying the engine's final answer
