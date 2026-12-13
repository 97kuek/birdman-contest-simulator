# node analysis/ren-vibration.js sweep | Rscript analysis/ren-spectrum.R
input <- file("stdin")
open(input)
cat("speed,rigidity,offset,cg,radius,damping,static_ratio,growth_s,osc_growth_s,osc_hz\n")
repeat {
  line <- readLines(input, n=1, warn=FALSE)
  if (!length(line)) break
  values <- as.numeric(strsplit(line, ",", fixed=TRUE)[[1]])
  n <- sqrt(length(values) - 7)
  stopifnot(n == floor(n))
  poles <- eigen(matrix(values[-(1:7)], n), only.values=TRUE)$values
  oscillatory <- poles[Im(poles) > 1e-6]
  mode <- oscillatory[which.max(Re(oscillatory))]
  stopifnot(length(mode) == 1)
  cat(paste(c(values[1:7], max(Re(poles)), Re(mode), Im(mode)/(2*pi)), collapse=","), "\n", sep="")
}
close(input)
