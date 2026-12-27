from types import SimpleNamespace
from agent.speech import assess_segments,TRANSCRIBE_OPTIONS

def seg(text,avg_logprob=-.2,no_speech_prob=.1):return SimpleNamespace(text=text,avg_logprob=avg_logprob,no_speech_prob=no_speech_prob)

def test_repetitive_hallucination_never_becomes_command():
    result=assess_segments([seg('Hemosen, Hemosen, Hemosen, Hemosen, Hemosen.')])
    assert result['needs_repeat'] and result['text']=='' and 'Hemosen' in result['raw_text']

def test_uncertain_and_no_speech_are_flagged():
    assert assess_segments([seg('approve',avg_logprob=-1.5)])['needs_repeat']
    assert assess_segments([seg('create folder',no_speech_prob=.95)])['needs_repeat']

def test_normal_instruction_preserves_exact_names():
    result=assess_segments([seg('Create MyPortfolio/website.html')])
    assert not result['needs_repeat'] and result['text']=='Create MyPortfolio/website.html'
    assert not assess_segments([])['needs_repeat']

def test_filter_and_decoding_settings():
    assert not TRANSCRIBE_OPTIONS['vad_filter'] and not TRANSCRIBE_OPTIONS['condition_on_previous_text']
    assert TRANSCRIBE_OPTIONS['no_speech_threshold']==.9
