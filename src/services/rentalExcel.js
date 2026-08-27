const ExcelJS = require('exceljs');

// 견본 파일의 회색 표, 재고 정상/초과 표시 색상을 공통으로 관리한다.
const COLORS = {
  black: 'FF000000',
  dark: 'FF333333',
  mid: 'FFBFBFBF',
  light: 'FFF2F2F2',
  white: 'FFFFFFFF',
  green: 'FFC6EFCE',
  greenText: 'FF006100',
  red: 'FFFFC7CE',
  redText: 'FF9C0006',
};

const thinBorder = {
  top: { style: 'thin', color: { argb: COLORS.dark } },
  left: { style: 'thin', color: { argb: COLORS.dark } },
  bottom: { style: 'thin', color: { argb: COLORS.dark } },
  right: { style: 'thin', color: { argb: COLORS.dark } },
};

// 표 머리글과 데이터 행의 모양을 두 시트에서 동일하게 유지한다.
function styleHeader(row) {
  row.height = 26;
  row.eachCell(cell => {
    cell.font = { bold: true, color: { argb: COLORS.black } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.mid } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  });
}

function styleDataRow(row, isStriped) {
  row.height = 22;
  row.eachCell({ includeEmpty: true }, cell => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isStriped ? COLORS.light : COLORS.white },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  });
}

function styleInventoryRow(row, isStriped) {
  for (const colNumber of [1, 2, 3, 4, 7, 8, 9, 10]) {
    const cell = row.getCell(colNumber);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isStriped ? COLORS.light : COLORS.white },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = thinBorder;
  }
}

function countByName(items, key) {
  return items.reduce((counts, item) => {
    const name = item[key];
    if (name) counts[name] = (counts[name] || 0) + 1;
    return counts;
  }, {});
}

// 동일 장비 신청 수가 총 재고보다 많으면 견본의 '초과' 열에 표시할 문구를 만든다.
function buildWarning(rental, cameraCounts, lensCounts, cameraStocks, lensStocks) {
  const warnings = [];

  if (rental.camera_name && cameraCounts[rental.camera_name] > (cameraStocks[rental.camera_name] || 0)) {
    warnings.push('바디 초과');
  }

  if (rental.lens_name && lensCounts[rental.lens_name] > (lensStocks[rental.lens_name] || 0)) {
    warnings.push('렌즈 초과');
  }

  return warnings.join(' ');
}

// 신청자별 장비 선택 내역을 견본의 '대여' 시트 형식으로 구성한다.
function createRentalSheet(workbook, rentals, cameras, lenses) {
  const sheet = workbook.addWorksheet('대여', {
    views: [{ state: 'frozen', ySplit: 1 }],
    properties: { defaultRowHeight: 22 },
  });

  sheet.columns = [
    { key: 'student_name', width: 16 },
    { key: 'camera_name', width: 31 },
    { key: 'lens_name', width: 36 },
    { key: 'bag_requested', width: 19 },
    { key: 'rental_time', width: 25 },
    { key: 'warning', width: 20 },
  ];

  const header = sheet.addRow(['이름', '카메라 바디', '렌즈', '가방 대여 (Y/N)', '대여 시간', '초과']);
  styleHeader(header);
  sheet.autoFilter = 'A1:F1';

  const cameraCounts = countByName(rentals, 'camera_name');
  const lensCounts = countByName(rentals, 'lens_name');
  const cameraStocks = Object.fromEntries(cameras.map(item => [item.name, Number(item.total_stock)]));
  const lensStocks = Object.fromEntries(lenses.map(item => [item.name, Number(item.total_stock)]));

  // 견본처럼 502행까지 직접 추가 입력할 수 있도록 드롭다운 범위를 확보한다.
  const inputLastRow = Math.max(502, rentals.length + 1);

  rentals.forEach((rental, index) => {
    const rowNumber = index + 2;
    const warning = buildWarning(rental, cameraCounts, lensCounts, cameraStocks, lensStocks);
    const row = sheet.addRow([
      rental.student_name,
      rental.camera_name,
      rental.lens_name || '',
      Number(rental.bag_count) > 0 ? 'Y' : 'N',
      rental.purpose || '',
      {
        // Excel에서 장비별 신청 수를 다시 계산해 재고 초과 여부를 자동 갱신한다.
        formula: `TRIM(IF(B${rowNumber}<>\"\",IF(COUNTIF($B$2:$B$${inputLastRow},B${rowNumber})>INDEX(BodiesQty,MATCH(B${rowNumber},BodiesNames,0)),\"바디 초과\",\"\"),\"\")&\" \"&IF(C${rowNumber}<>\"\",IF(COUNTIF($C$2:$C$${inputLastRow},C${rowNumber})>INDEX(LensesQty,MATCH(C${rowNumber},LensesNames,0)),\"렌즈 초과\",\"\"),\"\"))`,
        result: warning,
      },
    ]);

    styleDataRow(row, index % 2 === 1);
  });

  for (let rowNumber = rentals.length + 2; rowNumber <= inputLastRow; rowNumber += 1) {
    sheet.getRow(rowNumber).getCell(6).value = {
      formula: `TRIM(IF(B${rowNumber}<>\"\",IF(COUNTIF($B$2:$B$${inputLastRow},B${rowNumber})>INDEX(BodiesQty,MATCH(B${rowNumber},BodiesNames,0)),\"바디 초과\",\"\"),\"\")&\" \"&IF(C${rowNumber}<>\"\",IF(COUNTIF($C$2:$C$${inputLastRow},C${rowNumber})>INDEX(LensesQty,MATCH(C${rowNumber},LensesNames,0)),\"렌즈 초과\",\"\"),\"\"))`,
      result: '',
    };
  }

  // 카메라·렌즈는 재고 시트의 목록에서, 가방 여부는 Y/N 중에서만 선택하게 한다.
  for (let rowNumber = 2; rowNumber <= inputLastRow; rowNumber += 1) {
    sheet.getCell(`B${rowNumber}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['BodiesNames'],
      showErrorMessage: true,
      errorTitle: '카메라 선택 오류',
      error: '카메라 목록에 있는 모델을 선택해주세요.',
    };
    sheet.getCell(`C${rowNumber}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['LensesNames'],
      showErrorMessage: true,
      errorTitle: '렌즈 선택 오류',
      error: '렌즈 목록에 있는 모델을 선택해주세요.',
    };
    sheet.getCell(`D${rowNumber}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['\"Y,N\"'],
      showErrorMessage: true,
      errorTitle: '가방 대여 입력 오류',
      error: 'Y 또는 N을 선택해주세요.',
    };
  }

  // 재고를 넘긴 장비와 초과 문구는 견본처럼 붉은색으로 강조한다.
  sheet.addConditionalFormatting({
    ref: `B2:B${inputLastRow}`,
    rules: [{
      type: 'expression',
      formulae: [`AND(B2<>\"\",COUNTIF($B$2:$B$${inputLastRow},B2)>INDEX(BodiesQty,MATCH(B2,BodiesNames,0)))`],
      style: {
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.red } },
        font: { color: { argb: COLORS.redText }, bold: true },
      },
    }],
  });

  sheet.addConditionalFormatting({
    ref: `C2:C${inputLastRow}`,
    rules: [{
      type: 'expression',
      formulae: [`AND(C2<>\"\",COUNTIF($C$2:$C$${inputLastRow},C2)>INDEX(LensesQty,MATCH(C2,LensesNames,0)))`],
      style: {
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.red } },
        font: { color: { argb: COLORS.redText }, bold: true },
      },
    }],
  });

  sheet.addConditionalFormatting({
    ref: `F2:F${inputLastRow}`,
    rules: [{
      type: 'expression',
      formulae: ['F2<>\"\"'],
      style: {
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.red } },
        font: { color: { argb: COLORS.redText }, bold: true },
      },
    }],
  });

  return sheet;
}

// DB의 총 재고와 현재 신청 내역을 이용해 '카메라 목록' 재고표를 만든다.
function createInventorySheet(workbook, rentals, cameras, lenses, bagInventory) {
  const sheet = workbook.addWorksheet('카메라 목록', {
    views: [{ state: 'frozen', ySplit: 1 }],
    properties: { defaultRowHeight: 22 },
  });

  sheet.columns = [
    { width: 31 }, { width: 12 }, { width: 12 }, { width: 12 },
    { width: 3 }, { width: 3 },
    { width: 36 }, { width: 12 }, { width: 12 }, { width: 12 },
    { width: 3 }, { width: 3 },
    { width: 16 }, { width: 12 },
  ];

  const header = sheet.addRow([
    '카메라 바디', '초기 개수', '대여 개수', '남은 개수', null, null,
    '렌즈', '초기 개수', '대여 개수', '남은 개수', null, null,
    '가방', '개수',
  ]);
  styleHeader(header);

  const cameraCounts = countByName(rentals, 'camera_name');
  const lensCounts = countByName(rentals, 'lens_name');
  const maxRows = Math.max(cameras.length, lenses.length, 3);
  const rentalLastRow = Math.max(502, rentals.length + 1);

  for (let index = 0; index < maxRows; index += 1) {
    const rowNumber = index + 2;
    const camera = cameras[index];
    const lens = lenses[index];
    const row = sheet.getRow(rowNumber);

    if (camera) {
      const rented = cameraCounts[camera.name] || 0;
      row.getCell(1).value = camera.name;
      row.getCell(2).value = Number(camera.total_stock);
      row.getCell(3).value = {
        formula: `IF($A${rowNumber}<>\"\",COUNTIF('대여'!$B$2:$B$${rentalLastRow},$A${rowNumber}),\"\")`,
        result: rented,
      };
      row.getCell(4).value = {
        formula: `IF($A${rowNumber}<>\"\",$B${rowNumber}-$C${rowNumber},\"\")`,
        result: Number(camera.total_stock) - rented,
      };
    }

    if (lens) {
      const rented = lensCounts[lens.name] || 0;
      row.getCell(7).value = lens.name;
      row.getCell(8).value = Number(lens.total_stock);
      row.getCell(9).value = {
        formula: `IF($G${rowNumber}<>\"\",COUNTIF('대여'!$C$2:$C$${rentalLastRow},$G${rowNumber}),\"\")`,
        result: rented,
      };
      row.getCell(10).value = {
        formula: `IF($G${rowNumber}<>\"\",$H${rowNumber}-$I${rowNumber},\"\")`,
        result: Number(lens.total_stock) - rented,
      };
    }

    styleInventoryRow(row, index % 2 === 1);
  }

  const bagTotal = Number(bagInventory?.total_stock || 12);
  const bagRented = rentals.filter(item => Number(item.bag_count) > 0).length;

  // 가방은 별도 모델 목록이 없으므로 견본과 동일하게 우측 요약 영역에 표시한다.
  sheet.getCell('M2').value = '가방 개수';
  sheet.getCell('N2').value = bagTotal;
  sheet.getCell('M3').value = '대여 중';
  sheet.getCell('N3').value = {
    formula: `COUNTIF('대여'!$D$2:$D$${rentalLastRow},\"Y\")`,
    result: bagRented,
  };
  sheet.getCell('M4').value = '남은 개수';
  sheet.getCell('N4').value = { formula: 'N2-N3', result: bagTotal - bagRented };

  for (let rowNumber = 2; rowNumber <= 4; rowNumber += 1) {
    for (let colNumber = 13; colNumber <= 14; colNumber += 1) {
      const cell = sheet.getCell(rowNumber, colNumber);
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = thinBorder;
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: rowNumber % 2 === 0 ? COLORS.white : COLORS.light },
      };
    }
  }

  for (const [ref, lastRow] of [[`D2:D${cameras.length + 1}`, cameras.length], [`J2:J${lenses.length + 1}`, lenses.length]]) {
    if (lastRow > 0) {
      sheet.addConditionalFormatting({
        ref,
        rules: [{
          type: 'cellIs',
          operator: 'greaterThan',
          formulae: [0],
          style: {
            fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.green } },
            font: { color: { argb: COLORS.greenText } },
          },
        }],
      });
    }
  }

  sheet.addConditionalFormatting({
    ref: 'N4',
    rules: [{
      type: 'cellIs',
      operator: 'greaterThan',
      formulae: [0],
      style: {
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.green } },
        font: { color: { argb: COLORS.greenText } },
      },
    }],
  });

  return sheet;
}

// 라우트에서 조회한 DB 결과를 다운로드 가능한 ExcelJS 워크북으로 변환한다.
function buildRentalWorkbook({ rentals, cameras, lenses, bagInventory }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'HY-FOCUS Camera Rental System';
  workbook.company = 'HY-FOCUS';
  workbook.created = new Date();
  workbook.modified = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  workbook.calcProperties.forceFullCalc = true;

  createRentalSheet(workbook, rentals, cameras, lenses);
  createInventorySheet(workbook, rentals, cameras, lenses, bagInventory);

  const cameraLastRow = Math.max(cameras.length + 1, 2);
  const lensLastRow = Math.max(lenses.length + 1, 2);

  // 드롭다운과 INDEX/MATCH 수식이 재고 시트 범위를 이름으로 참조하게 한다.
  workbook.definedNames.add(`'카메라 목록'!$A$2:$A$${cameraLastRow}`, 'BodiesNames');
  workbook.definedNames.add(`'카메라 목록'!$B$2:$B$${cameraLastRow}`, 'BodiesQty');
  workbook.definedNames.add(`'카메라 목록'!$G$2:$G$${lensLastRow}`, 'LensesNames');
  workbook.definedNames.add(`'카메라 목록'!$H$2:$H$${lensLastRow}`, 'LensesQty');

  return workbook;
}

module.exports = { buildRentalWorkbook };
