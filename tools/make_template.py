from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation

wb = Workbook()
ws = wb.active
ws.title = 'Players'
headers = ['S.No', 'Name', 'Details', 'Role', 'Unavailability', 'Photo (Google Drive link)']
widths = [8, 28, 48, 18, 30, 60]
head_fill = PatternFill('solid', start_color='163D8F')
input_fill = PatternFill('solid', start_color='FFF9DB')
thin = Side(style='thin', color='D9DEE7')
for i, (h, w) in enumerate(zip(headers, widths), start=1):
    c = ws.cell(row=1, column=i, value=h)
    c.font = Font(name='Arial', bold=True, color='FFFFFF', size=11)
    c.fill = head_fill
    c.alignment = Alignment(vertical='center')
    ws.column_dimensions[c.column_letter].width = w
ws.row_dimensions[1].height = 24
for r in range(2, 302):
    sn = ws.cell(row=r, column=1, value=r - 1)   # serial numbers already filled in
    sn.font = Font(name='Arial', size=11, color='555555'); sn.border = Border(bottom=thin)
    sn.alignment = Alignment(vertical='top', horizontal='center')
    for col in range(2, 7):
        c = ws.cell(row=r, column=col)
        c.font = Font(name='Arial', size=11)
        c.fill = input_fill
        c.border = Border(bottom=thin)
        c.alignment = Alignment(vertical='top', wrap_text=(col == 3))
ws.freeze_panes = 'A2'
# Name is needed for every player
dv = DataValidation(type='textLength', operator='lessThanOrEqual', formula1='60', allow_blank=True,
                    showErrorMessage=True, errorTitle='Name too long', error='Keep the name under 60 characters.')
ws.add_data_validation(dv); dv.add('B2:B301')
# Role: pick from the list, or type any other role (no error for other values)
roles = DataValidation(type='list', formula1='"Batter,Bowler,All-rounder,Wicket-keeper"', allow_blank=True, showErrorMessage=False,
                       showInputMessage=True, promptTitle='Role', prompt='Pick Batter, Bowler, All-rounder or Wicket-keeper, or type another role.')
ws.add_data_validation(roles); roles.add('D2:D301')

# How-to sheet with the legend and one example row
hw = wb.create_sheet('How to fill')
hw.column_dimensions['A'].width = 28; hw.column_dimensions['B'].width = 48
hw.column_dimensions['C'].width = 28; hw.column_dimensions['D'].width = 18; hw.column_dimensions['E'].width = 30; hw.column_dimensions['F'].width = 60
rows = [
    ('How to fill the players sheet', None, None, None),
    (None, None, None, None),
    ('Type one player per row on the Players sheet, starting in row 2. Fill only the yellow cells, and keep the header row and the S.No column as they are.', None, None, None),
    ('Only Name is required. Leave any other column empty if you don’t have it.', None, None, None),
    (None, None, None, None),
    ('Column', 'What to put in it', None, None),
    ('S.No', 'Already filled in. During the auction you can bring a player up by this number, or pick at random from a range such as 1 to 40.', None, None),
    ('Name', 'The player’s name, as it should appear on the projector.', None, None),
    ('Details', 'One line shown under the name, e.g. department, batch or playing style.', None, None),
    ('Role', 'Pick Batter, Bowler, All-rounder or Wicket-keeper from the drop-down, or type another role.', None, None),
    ('Unavailability', 'Dates or matches the player can’t make. Shown to the captains while they bid.', None, None),
    ('Photo (Google Drive link)', 'In Google Drive, right-click the photo → Share → set General access to “Anyone with the link” → Copy link, then paste it here.', None, None),
    (None, None, None, None),
    ('Example row (copy the format, not the player):', None, None, None),
    ('S.No', 'Name', 'Details', 'Role', 'Unavailability', 'Photo (Google Drive link)'),
    (1, 'Rahul Sharma', 'Right-hand bat, off-spin · Dept. of Physics', 'All-rounder', 'Not available 12–14 Jan', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456/view?usp=sharing'),
    (None, None, None, None),
    ('When it’s filled in, save it and upload it on the auction screen with “Upload players sheet”. You can also upload a CSV, or download a Google Sheet as .xlsx.', None, None, None),
]
for r, vals in enumerate(rows, start=1):
    vals = tuple(vals) + (None,) * (6 - len(vals))
    for c, v in enumerate(vals, start=1):
        if v is not None:
            cell = hw.cell(row=r, column=c, value=v)
            cell.font = Font(name='Arial', size=11)
            cell.alignment = Alignment(vertical='top', wrap_text=(c == 2))
hw['A1'].font = Font(name='Arial', bold=True, size=14)
for c in 'AB':
    hw[f'{c}6'].font = Font(name='Arial', bold=True, size=11)
for r in (7, 8, 9, 10, 11, 12):
    hw[f'A{r}'].font = Font(name='Arial', bold=True, size=11)
hw['A14'].font = Font(name='Arial', bold=True, size=11)
for c in 'ABCDEF':
    hw[f'{c}15'].font = Font(name='Arial', bold=True, color='FFFFFF', size=11)
    hw[f'{c}15'].fill = head_fill
    hw[f'{c}16'].fill = PatternFill('solid', start_color='EEF1F6')
    hw[f'{c}16'].font = Font(name='Arial', italic=True, size=11, color='555555')
for r in (3, 4, 18):
    hw.merge_cells(f'A{r}:F{r}')
    hw[f'A{r}'].alignment = Alignment(wrap_text=True, vertical='top')
    hw.row_dimensions[r].height = 30
hw.row_dimensions[7].height = 44
hw.row_dimensions[10].height = 30
hw.row_dimensions[12].height = 44
wb.active = 0
wb.save('/home/claude/cricket-auction/players-template.xlsx')
print('saved')
