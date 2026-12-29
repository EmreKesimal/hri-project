"""Statistical analysis and figures of the study "Who Needs to Know?".

    pip install -r analysis/requirements.txt
    python analysis/analyze.py

Reads the three exports in analysis/data, prints every statistic to the console
and writes the figures to analysis/figures. Robot A corrects publicly, robot B
privately and robot C stays silent. The participant is the unit of analysis:
repeated batches are averaged per participant and robot, and batches without a
robot response have no rating and are never imputed.
"""
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.backends.backend_pdf import PdfPages
from scipy import stats

HERE = Path(__file__).resolve().parent
DATA = HERE / 'data'
FIGURES = HERE / 'figures'

# ---------------------------------------------------------------------------
# Data
# ---------------------------------------------------------------------------
sessions = pd.read_csv(DATA / 'sessions.csv').rename(columns={'participant_id': 'id'})
responses = pd.read_csv(DATA / 'responses.csv')
events = pd.read_csv(DATA / 'events.csv')
for frame in [events, responses]:
    frame['id'] = frame.session_id.map(sessions.set_index('session_id').id)
assert sessions.id.is_unique and sessions.status.eq('completed').all()

KEY = ['id', 'batch', 'packageId']
METRICS = ['fail', 'rtMs']


def events_of(kind):
    return events[events.type == kind]


def wide(frame, column):
    """One row per participant, one column per robot (mean over batches)."""
    return frame.pivot_table(index='id', columns='robot', values=column)


# One row per participant
background = responses.query("kind=='background'").set_index('id')
people = sessions.set_index('id').join(background[['age', 'gender', 'gaming', 'robotExperience']])

# Ratings after each batch, and ratings of each robot after the task
batch_ratings = responses.query("kind=='batch_rating'").copy()
robot_ratings = responses.query("kind=='robot_rating'").copy()
robot_ratings['competence'] = robot_ratings.filter(regex='^rosas_').mean(axis=1)

# One row per package with the outcome of its first attempt (a timeout is a failure)
first_attempts = events[((events.type == 'placement') & (events.attempt == 1)) | (events.type == 'package_timeout')]
packages = events_of('package_presented')[KEY + ['index', 'robot', 'targetIndex', 'policy']].merge(
    first_attempts[KEY + ['correct', 'rtMs', 'type']], on=KEY, validate='1:1')
assert len(packages) == len(events_of('package_presented'))
packages['fail'] = 100 * (packages.correct != True)  # noqa: E712 (timeouts have no value)
packages['trigger'] = packages.set_index(KEY).index.isin(events_of('robot_response_triggered').set_index(KEY).index)

people['practice'] = packages.query('batch==0').groupby('id').fail.sum() / 100
packages = (
    packages.query('batch>0')
    .merge(events_of('batch_start')[['id', 'batch', 'rule']], on=['id', 'batch'], validate='m:1')
    .sort_values(['id', 'batch', 'index']))
packages['pos'] = packages.targetIndex + 1

# 48 packages per participant, and a rating exactly for the batches with a robot response
assert packages.groupby('id').size().eq(48).all()
assert set(map(tuple, packages[packages.trigger][KEY[:2]].values)) == set(map(tuple, batch_ratings[KEY[:2]].values))
print('Unrated', packages.groupby(KEY[:2]).fail.sum().loc[lambda v: v == 0].size)

people = people.join(packages.groupby('id')[METRICS].mean())
people['emb'] = batch_ratings.groupby('id').embarrassment.mean()
embarrassment = wide(batch_ratings, 'embarrassment')
people['gap'] = embarrassment.A - embarrassment.B  # public minus private

# ---------------------------------------------------------------------------
# Sample
# ---------------------------------------------------------------------------
print(people[['bystander', 'gender', 'practice', 'fail', 'rtMs', 'emb', 'gap']].round(2))
for g in ['gender', 'bystander', 'gaming', 'language', 'robotExperience']:
    print(people.groupby(g)[['fail', 'rtMs', 'emb', 'gap']].agg(['mean', 'count']).round(2))
print(pd.crosstab(people.gender, people.bystander), people.age.describe())


# ---------------------------------------------------------------------------
# Hypothesis tests
# ---------------------------------------------------------------------------
def test(label, a, b, paired=True):
    """Paired t test (with dz) or Welch t test; prints means, 95% CI and p, returns p."""
    if paired:
        both = pd.concat([a, b], axis=1).dropna()
        a, b = both.iloc[:, 0], both.iloc[:, 1]
        d = a - b
        res = stats.ttest_1samp(d, 0)
        dz = d.mean() / d.std()
    else:
        a, b = a.dropna(), b.dropna()
        res = stats.ttest_ind(a, b, equal_var=False)
        dz = np.nan
    print('%s n=%s/%s %.3f vs %.3f diff %.3f CI [%.3f, %.3f] t(%.2f)=%.3f p=%.6g dz=%.3f' % (
        label, len(a), len(b), a.mean(), b.mean(), a.mean() - b.mean(),
        *res.confidence_interval(), res.df, res.statistic, res.pvalue, dz))
    return res.pvalue


def group(column, by='bystander', level='present'):
    """Between-subjects comparison of one participant-level column."""
    member = people[by] == level
    return test(by + ' ' + column, people.loc[member, column], people.loc[~member, column], False)


# The first six comparisons and the bystander effect (H2) form the Holm family
pvals = []
for frame, column, pair in [
    (batch_ratings, 'embarrassment', 'AB'),
    (batch_ratings, 'respect', 'BA'),
    (robot_ratings, 'helpful', 'BC'),
    (robot_ratings, 'competence', 'BC'),
    (batch_ratings, 'socialExposure', 'AC'),
    (batch_ratings, 'socialExposure', 'BC'),
    (robot_ratings, 'rosas_competent', 'BC'),
    (robot_ratings, 'respectful', 'BA'),
]:
    w = wide(frame, column)
    print(column, w.mean().round(3).to_dict(), w.count().to_dict())
    p = test(column + pair, w[pair[0]], w[pair[1]])
    if len(pvals) < 6:
        pvals.append(p)
pvals.append(group('gap'))
pvals = np.array(pvals)
order = pvals.argsort()
holm = np.minimum(1, np.maximum.accumulate(pvals[order] * np.arange(len(pvals), 0, -1)))
print('Holm in original order', holm[order.argsort()])

for c in ['emb', 'fail', 'rtMs']:
    group(c)
for c in ['emb', 'gap', 'fail', 'rtMs']:
    group(c, 'gender', 'woman')
print('preference', responses.preferredRobot.value_counts(), responses.filter(regex='^correct').sum())
print('emb by group', embarrassment.groupby(people.bystander).agg(['mean', 'count']))

# ---------------------------------------------------------------------------
# Outliers, sorting rules and stability of repeated ratings
# ---------------------------------------------------------------------------
for c in ['fail', 'rtMs', 'emb', 'gap', 'practice']:
    v = people[c]
    low, high = v.quantile([.25, .75])
    k = 1.5 * (high - low)
    print('fences', c, low - k, high + k, v[(v < low - k) | (v > high + k)].to_dict())
print('practice vs errors', stats.spearmanr(people.practice, people.fail))

print(packages.groupby(['rule', 'pos'])[METRICS].mean(), packages.type.value_counts(), packages.trigger.sum())
for c in METRICS:
    for positions in [[3, 4, 5], [3, 4, 5, 17]]:
        q = packages.groupby(['id', packages.pos.isin(positions)])[c].mean().unstack()
        test(str(positions) + c, q[True], q[False])

# Each robot assists twice: compare the first round (batches 1-3) with the second (4-6)
for frame, columns in [(batch_ratings, ['embarrassment', 'respect', 'socialExposure']), (packages, METRICS)]:
    for c in columns:
        w = frame.groupby(['id', 'robot', frame.batch.gt(3).rename('second')])[c].mean().unstack().dropna()
        d = w[True] - w[False]
        print(c, len(d), d.index.get_level_values(0).nunique(), d.mean(), d.abs().mean(),
              d.abs().groupby(level=1).agg(['size', 'mean']), stats.spearmanr(w[False], w[True]).statistic)
        if c == 'embarrassment':
            print(w, (d.abs() <= 10).sum())
for robot in 'ABC':
    people[robot] = embarrassment[robot]
    group(robot)
    rounds = batch_ratings[batch_ratings.robot == robot].pivot_table(
        index='id', columns=batch_ratings.batch.gt(3), values='embarrassment')
    print('repeat rho', robot, rounds.corr(method='spearman').iloc[0, 1])
print('matched', embarrassment.dropna(subset=['A', 'B']).groupby(people.bystander).mean())

# Sensitivity of the bystander effect to unusual participants
for skip in [['L09'], ['L08'], ['L03', 'L09', 'L10']]:
    rest = people.drop(skip)
    for c in ['gap', 'fail']:
        test(str(skip) + c, rest[rest.bystander == 'present'][c], rest[rest.bystander == 'absent'][c], False)
for c in ['age', 'robotExperience']:
    for y in ['emb', 'fail', 'rtMs', 'gap']:
        print(c, y, stats.spearmanr(people[c], people[y], nan_policy='omit'))

# ---------------------------------------------------------------------------
# Behaviour after a correction
# ---------------------------------------------------------------------------
# Compare the next new package inside the same batch. Predecessors that timed out are excluded.
packages['prev'] = packages.trigger.where(packages.type == 'placement').groupby([packages.id, packages.batch]).shift()
for c in METRICS:
    w = packages.groupby(['id', 'batch', 'prev'])[c].mean().unstack().dropna()
    q = w.groupby(level=0).mean()
    print(len(w))
    test('post ' + c, q[True], q[False])


def model(data, y, predictor, factors, controls):
    """Fixed-effects regression with participant-clustered SE (CR1) and t(G-1) intervals."""
    t = data.dropna(subset=[y, predictor] + controls)
    X = pd.get_dummies(t[factors].astype(str), drop_first=True, dtype=float)
    A = np.column_stack([t[predictor], np.ones(len(t)), t[controls], X]).astype(float)
    b = np.linalg.lstsq(A, t[y], rcond=None)[0]
    n, k = len(t), np.linalg.matrix_rank(A)
    assert np.linalg.matrix_rank(A[:, 1:]) == k - 1
    scores = A * (t[y].values - A @ b)[:, None]
    S = pd.DataFrame(scores).groupby(t.id.values).sum().values
    g = len(S)
    se = np.linalg.norm(S @ np.linalg.pinv(A.T @ A)[:, 0]) * np.sqrt(g / (g - 1) * (n - 1) / (n - k))
    print(predictor, y, 'N,clusters', n, g, 'coef CI p', b[0],
          b[0] + np.array([-1, 1]) * se * stats.t.ppf(.975, g - 1), 2 * stats.t.sf(abs(b[0] / se), g - 1))


batches = packages.groupby(['id', 'batch', 'rule', 'robot'], as_index=False)[METRICS].mean().merge(
    batch_ratings[['id', 'batch', 'embarrassment']], how='left')
batches['ten'] = batches.embarrassment / 10  # effect per 10 points of embarrassment
for col in ['fail', 'rtMs', 'rule', 'robot']:
    batches['next' + col] = batches.groupby('id')[col].shift(-1)
packages['block'] = packages.id + '_' + packages.batch.astype(str)
for c in METRICS:
    model(packages, c, 'prev', ['block', 'index'], [])
    model(batches, 'next' + c, 'ten', ['id', 'nextrule', 'batch', 'robot'], ['fail', 'rtMs'])

placed = packages[packages.type == 'placement']
print('timeouts excluded', placed.groupby(['id', packages.pos.isin([1, 18])]).fail.mean().unstack().mean())
print('practice counts', people.practice.value_counts())
print('wrong only', placed.groupby('id').fail.mean().groupby(people.bystander).mean())
print('silent noticed', responses.silentNoticed.describe())

# ---------------------------------------------------------------------------
# Figures (the captions quote the statistics printed above)
# ---------------------------------------------------------------------------
plt.rcParams.update({
    'font.size': 12,
    'axes.spines.top': False,
    'axes.spines.right': False,
    'axes.spines.left': False,
    'text.color': '#172D43',
    'axes.titleweight': 'bold',
    'axes.titlepad': 16,
    'axes.labelcolor': '#33465b',
    'axes.edgecolor': '#bbc4cb',
})
COLORS = ['#c73843', '#007d77', '#6256aa']
NAMES = ['Public', 'Private', 'Silent']
BLUE, ORANGE = '#47668a', '#ad5325'

FIGURES.mkdir(exist_ok=True)
pdf = PdfPages(FIGURES / 'all_figures.pdf')


def page(title, subtitle, n):
    fig, axes = plt.subplots(1, n, figsize=(13, 6.6))
    fig.subplots_adjust(left=.065, right=.97, bottom=.21, top=.73, wspace=.32)
    fig.text(.04, .90, title, fontsize=23, weight='bold')
    fig.text(.04, .83, subtitle, fontsize=13)
    for ax in axes:
        ax.grid(axis='y', color='#e4e8ec')
        ax.set_axisbelow(True)
        ax.tick_params(length=0, pad=7)
    return fig, axes


def save(fig, name, note):
    fig.text(.04, .055, note, fontsize=11, color='#485d70')
    pdf.savefig(fig)
    fig.savefig(FIGURES / f'{name}.png', dpi=200)
    plt.close(fig)


def dots(ax, series, labels, colors, title, limits):
    """Participant scores with the mean and its 95% t interval."""
    ax.set_title(title)
    for i, (v, c) in enumerate(zip(series, colors)):
        v = v.dropna().sort_values()
        m = v.mean()
        h = stats.sem(v) * stats.t.ppf(.975, len(v) - 1)
        ax.scatter(i + np.linspace(-.15, .15, len(v)), v, color=c, alpha=.27, s=27)
        ax.errorbar(i, m, yerr=h, fmt='o', ms=9, color=c, capsize=6, lw=2.5)
        ax.text(i, limits[1] * .94, f'{m:.2f}', ha='center', color=c, weight='bold')
    ax.set(xticks=range(len(labels)), xticklabels=labels, ylim=limits, xlim=(-.5, len(labels) - .5))


# 1 and 2: ratings per policy
for name, title, subtitle, counts, panels in [
    ('01_reactions', 'How did participants feel after correction?',
     'Ratings followed 87 of 120 batches. Each participant contributes one average per available policy.',
     'Public n = 19, private n = 20, silent n = 19.',
     [(batch_ratings, 'embarrassment', 'Embarrassment  /  100'),
      (batch_ratings, 'respect', 'Respect  /  7'),
      (batch_ratings, 'socialExposure', 'Social exposure  /  7')]),
    ('02_robots', 'How did participants rate each robot?',
     '15 chose private correction, 3 chose silent gaze and 2 chose public correction.',
     'All n = 20. Competence averages six RoSAS items.',
     [(robot_ratings, 'helpful', 'Helpfulness  /  7'),
      (robot_ratings, 'competence', 'Competence  /  7'),
      (robot_ratings, 'respectful', 'Respectfulness  /  7')]),
]:
    fig, axes = page(title, subtitle, 3)
    for ax, (frame, column, panel_title) in zip(axes, panels):
        w = wide(frame, column)
        dots(ax, [w[i] for i in 'ABC'], NAMES, COLORS, panel_title, (0, 115 if column == 'embarrassment' else 8.3))
    save(fig, name, 'Dots show participant scores. Large markers show means with 95% t intervals.   ' + counts)

# 3: bystander effect
fig, (left, right) = page(
    'The public–private gap widened with a bystander',
    'Matched ratings only. The gap increased by 23.03 points (95% CI 2.82 to 43.24).', 2)
groups = [people.bystander == g for g in ['absent', 'present']]
labels = ['No bystander', 'Bystander']
for i in range(2):
    left.plot(labels, [embarrassment.loc[g, ['A', 'B']].dropna().mean().iloc[i] for g in groups],
              '-o', lw=3, ms=9, label=NAMES[i], c=COLORS[i])
left.set(ylim=(0, 100), xlim=(-.3, 1.3), title='Mean embarrassment by policy')
left.legend(frameon=False)
dots(right, [people.gap[g] for g in groups], labels, [BLUE, ORANGE], 'Public minus private', (-15, 115))
save(fig, '03_bystander',
     'No bystander n = 10, bystander n = 9. Bars at right show 95% t intervals. '
     'Excluding L09 reduces the gap difference to 19.67 (p = .0503).')

# 4: difficulty of the sorting rules
fig, axes = page(
    'Interior positions took longer and produced more errors',
    'Each rule had 160 packages. Positions count from the left in an 18-character code.', 2)
for ax, c, title in zip(axes, METRICS, ['First-attempt failures (%)', 'Time to first placement (seconds)']):
    v = packages.groupby('pos')[c].mean() / (1000 if c == 'rtMs' else 1)
    ax.bar(range(6), v, color=[COLORS[1] if i in [1, 18] else BLUE for i in v.index], width=.68)
    ax.set(xticks=range(6), xticklabels=['1\nR3', '3\nR1', '4\nR6', '5\nR4', '17\nR5', '18\nR2'],
           title=title, ylim=(0, v.max() * 1.2))
    for i, m in enumerate(v):
        ax.text(i, m + v.max() * .035, f'{m:.2f}', ha='center')
save(fig, '04_rules',
     'Teal marks the two endpoints. Each position used a different character set. '
     'Three timeouts count as failures and have no placement time.')

# 5: behaviour after a correction
fig, axes = page(
    'Participants slowed down after a correction',
    'Within each eligible batch, compare the next new package after a correct placement or a robot correction.', 2)
for ax, c, title, limit in zip(
        axes, METRICS[::-1], ['Time to first placement (seconds)', 'First-attempt failures (%)'], [5, 65]):
    w = packages.groupby(['id', 'batch', 'prev'])[c].mean().unstack().dropna().groupby(level=0).mean()
    w = w / (1000 if c == 'rtMs' else 1)
    dots(ax, [w[False], w[True]], ['After correct', 'After correction'], [BLUE, COLORS[0]], title,
         (0, max(limit, w.max().max() * 1.2)))
save(fig, '05_behavior',
     'Means and 95% t intervals across 20 participants, 84 matched batches. '
     'Adjusting for package order, the error reduction was uncertain (p = .103).')

# 6: stability of the embarrassment ratings
fig, axes = page(
    'Repeated embarrassment ratings varied by person',
    'Each point pairs the same participant and robot across both rounds. The diagonal marks equal scores.', 3)
for ax, robot, c, name in zip(axes, 'ABC', COLORS, NAMES):
    w = batch_ratings[batch_ratings.robot == robot].pivot_table(
        index='id', columns=batch_ratings.batch.gt(3), values='embarrassment').dropna()
    ax.plot([0, 100], [0, 100], '--', c='#a5b4c3')
    ax.scatter(w[False], w[True], c=c, s=60)
    ax.set(title=f'{name}  ·  {len(w)} pairs', xlabel='First round', ylabel='Second round',
           xlim=(-4, 104), ylim=(-4, 104))
save(fig, '06_repeats',
     '29 pairs from 16 participants. Mean absolute change was 11.76 points. Unrated batches were left missing.')
pdf.close()
